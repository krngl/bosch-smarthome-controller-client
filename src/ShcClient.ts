import { Agent } from 'node:https';
import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios';
import { z } from 'zod';

import { ApiError, AuthenticationError, JsonRpcError } from './errors';
import type { Device, DeviceService, PollEvent, Room, Schedule } from './types';
import { DeviceSchema, DeviceServiceSchema, parsePollEvent, RoomSchema, SchedulesSchema } from './types';

export enum Url {
  ROOMS = '/smarthome/rooms',
  DEVICES = '/smarthome/devices',
  SERVICES = '/smarthome/services',
  SCHEDULES = '/smarthome/schedule',
  JSON_RPC = '/remote/json-rpc',
}

export const DEFAULT_PORT = 8444;
export const DEFAULT_TIMEOUT_MS = 10000;
export const DEFAULT_LONG_POLL_SECONDS = 30;

/** every event the controller publishes */
const EVENT_TOPIC = 'com/bosch/sh/remote/*';

export interface ShcClientParams {
  /** IP address or host name of the controller */
  host: string;
  /** PEM client certificate, registered with the controller */
  cert: string;
  /** PEM private key of the client certificate */
  key: string;
  port?: number;
  /**
   * PEM certificate of the CA that signed the controller's certificate. Without it, the controller's certificate is not verified.
   * With it, the chain is verified but not the host name: the certificate is issued to the controller's serial, not its address.
   */
  ca?: string;
  /** request timeout in milliseconds, defaults to 10 seconds; a long poll waits its poll time on top */
  timeout?: number;
}

export interface RoomParams {
  roomId: string;
}

export interface DeviceParams {
  deviceId: string;
}

export interface DeviceServiceParams extends DeviceParams {
  serviceId: string;
}

export interface LongPollParams {
  subscriptionId: string;
  /** how long the controller holds the request open when there is nothing to report, defaults to 30 seconds */
  timeoutSeconds?: number;
}

export interface PollParams {
  timeoutSeconds?: number;
}

const path = (...segments: string[]) => segments.map((segment) => encodeURIComponent(segment)).join('/');

const errorCode = (data: unknown): string | undefined => {
  if (data !== null && typeof data === 'object') {
    const { errorCode } = data as Record<string, unknown>;
    return typeof errorCode === 'string' ? errorCode : undefined;
  }
  return undefined;
};

const JsonRpcResponseSchema = z.object({
  result: z.unknown().optional(),
  error: z.object({ code: z.number().optional(), message: z.string().optional() }).optional(),
});

class ShcClient {
  private readonly api: AxiosInstance;
  private readonly timeout: number;
  private subscriptionId?: string;

  constructor({ host, cert, key, ca, port = DEFAULT_PORT, timeout = DEFAULT_TIMEOUT_MS }: ShcClientParams) {
    this.timeout = timeout;
    this.api = axios.create({
      timeout,
      baseURL: `https://${host}:${port}`,
      headers: { 'Content-Type': 'application/json' },
      httpsAgent: new Agent({
        cert,
        key,
        ...(ca ? { ca, checkServerIdentity: () => undefined } : { rejectUnauthorized: false }),
      }),
      // status codes are turned into errors in request()
      validateStatus: () => true,
    });
  }

  private async request<T = unknown>(config: AxiosRequestConfig): Promise<T> {
    const response = await this.api.request<T>(config);

    if (response.status === 401 || response.status === 403) {
      throw new AuthenticationError(response.status);
    }
    if (response.status >= 400) {
      throw new ApiError(response.status, errorCode(response.data));
    }

    return response.data;
  }

  private async call(method: string, params: unknown[], config: AxiosRequestConfig = {}): Promise<unknown> {
    const data = await this.request({ ...config, method: 'POST', url: Url.JSON_RPC, data: { jsonrpc: '2.0', method, params } });
    const { result, error } = JsonRpcResponseSchema.parse(data);

    if (error) {
      throw new JsonRpcError(method, error.code, error.message);
    }

    return result;
  }

  /**
   * Rooms
   */
  public async getRooms(): Promise<Room[]> {
    const data = await this.request({ method: 'GET', url: Url.ROOMS });

    return z.array(RoomSchema).parse(data);
  }

  public async getRoom({ roomId }: RoomParams): Promise<Room> {
    const data = await this.request({ method: 'GET', url: `${Url.ROOMS}/${path(roomId)}` });

    return RoomSchema.parse(data);
  }

  /**
   * Devices
   */
  public async getDevices(): Promise<Device[]> {
    const data = await this.request({ method: 'GET', url: Url.DEVICES });

    return z.array(DeviceSchema).parse(data);
  }

  public async getDevice({ deviceId }: DeviceParams): Promise<Device> {
    const data = await this.request({ method: 'GET', url: `${Url.DEVICES}/${path(deviceId)}` });

    return DeviceSchema.parse(data);
  }

  /**
   * Device services: the state of every device, one entry per service (temperature, valve, battery…)
   */
  public async getServices(): Promise<DeviceService[]> {
    const data = await this.request({ method: 'GET', url: Url.SERVICES });

    return z.array(DeviceServiceSchema).parse(data);
  }

  public async getDeviceServices({ deviceId }: DeviceParams): Promise<DeviceService[]> {
    const data = await this.request({ method: 'GET', url: `${Url.DEVICES}/${path(deviceId, 'services')}` });

    return z.array(DeviceServiceSchema).parse(data);
  }

  public async getDeviceService({ deviceId, serviceId }: DeviceServiceParams): Promise<DeviceService> {
    const data = await this.request({ method: 'GET', url: `${Url.DEVICES}/${path(deviceId, 'services', serviceId)}` });

    return DeviceServiceSchema.parse(data);
  }

  /**
   * Schedules: the active weekly schedule of every room climate control and smart plug
   */
  public async getSchedules(): Promise<Schedule[]> {
    const data = await this.request({ method: 'GET', url: Url.SCHEDULES });

    return SchedulesSchema.parse(data);
  }

  /**
   * Long polling
   */
  /** subscribes to every event the controller publishes, returns the subscription id */
  public async subscribe(): Promise<string> {
    return z.string().parse(await this.call('RE/subscribe', [EVENT_TOPIC, null]));
  }

  /**
   * Waits for events on a subscription and returns them, or an empty list when the time ran out. Events the client has no schema
   * for come back as {@link PollEventType.OTHER}. Throws {@link JsonRpcError} when the subscription expired.
   */
  public async longPoll({ subscriptionId, timeoutSeconds = DEFAULT_LONG_POLL_SECONDS }: LongPollParams): Promise<PollEvent[]> {
    const result = await this.call('RE/longPoll', [subscriptionId, timeoutSeconds], { timeout: timeoutSeconds * 1000 + this.timeout });

    return z.array(z.unknown()).parse(result).map(parsePollEvent);
  }

  public async unsubscribe({ subscriptionId }: Pick<LongPollParams, 'subscriptionId'>): Promise<void> {
    await this.call('RE/unsubscribe', [subscriptionId]);
  }

  /**
   * One long poll on a subscription the client manages: it subscribes first if needed, and drops the subscription when a poll
   * fails, so the next call starts a new one. Call it in a loop.
   */
  public async poll({ timeoutSeconds }: PollParams = {}): Promise<PollEvent[]> {
    this.subscriptionId ??= await this.subscribe();
    try {
      return await this.longPoll({ subscriptionId: this.subscriptionId, timeoutSeconds });
    } catch (error) {
      this.subscriptionId = undefined;
      throw error;
    }
  }
}

export { ShcClient };
