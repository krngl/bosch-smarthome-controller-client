import { z } from 'zod';

import { type Known, known } from './common';

/** the `@type` of the service states typed here */
export enum StateType {
  TEMPERATURE_LEVEL = 'temperatureLevelState',
  HUMIDITY_LEVEL = 'humidityLevelState',
  VALVE_TAPPET = 'valveTappetState',
  CLIMATE_CONTROL = 'climateControlState',
  TEMPERATURE_OFFSET = 'temperatureOffsetState',
  CHILD_LOCK = 'childLockState',
  SHUTTER_CONTACT = 'shutterContactState',
  BINARY_SWITCH = 'binarySwitchState',
  MULTI_LEVEL_SWITCH = 'multiLevelSwitchState',
  POWER_METER = 'powerMeterState',
  COMMUNICATION_QUALITY = 'communicationQualityState',
}

export enum ValveTappetValue {
  VALVE_ADAPTION_SUCCESSFUL = 'VALVE_ADAPTION_SUCCESSFUL',
  VALVE_ADAPTION_IN_PROGRESS = 'VALVE_ADAPTION_IN_PROGRESS',
  RUN_TO_START_POSITION = 'RUN_TO_START_POSITION',
  IN_START_POSITION = 'IN_START_POSITION',
  RANGE_TOO_BIG = 'RANGE_TOO_BIG',
}

export enum OperationMode {
  AUTOMATIC = 'AUTOMATIC',
  MANUAL = 'MANUAL',
}

export enum RoomControlMode {
  HEATING = 'HEATING',
  OFF = 'OFF',
}

export enum ShutterContactValue {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

const state = <T extends StateType, S extends z.ZodRawShape>(type: T, shape: S) =>
  // loose: fields not typed here stay on the state, so it can be stored or forwarded as the controller sent it
  z.looseObject({ '@type': z.literal(type), ...shape });

export const TemperatureLevelStateSchema = state(StateType.TEMPERATURE_LEVEL, { temperature: z.number() });
export const HumidityLevelStateSchema = state(StateType.HUMIDITY_LEVEL, { humidity: z.number() });
export const ValveTappetStateSchema = state(StateType.VALVE_TAPPET, {
  /** how far the valve is open, 0–100 % */
  position: z.number(),
  value: known<ValveTappetValue>(),
});
export const ClimateControlStateSchema = state(StateType.CLIMATE_CONTROL, {
  operationMode: known<OperationMode>(),
  roomControlMode: known<RoomControlMode>(),
  setpointTemperature: z.number(),
  boostMode: z.boolean().optional(),
  summerMode: z.boolean().optional(),
  ventilationMode: z.boolean().optional(),
  low: z.boolean().optional(),
  away: z.boolean().optional(),
  hasDemand: z.boolean().optional(),
  activeScheduleId: z.string().optional(),
  nextChange: z
    .looseObject({
      nextSetpointTemperature: z.number().optional(),
      nextOperationMode: known<OperationMode>().optional(),
      /** ISO 8601 */
      nextSetPointTemperatureChange: z.string().optional(),
    })
    .optional(),
});
export const TemperatureOffsetStateSchema = state(StateType.TEMPERATURE_OFFSET, {
  offset: z.number(),
  minOffset: z.number().optional(),
  maxOffset: z.number().optional(),
  stepSize: z.number().optional(),
});
export const ChildLockStateSchema = state(StateType.CHILD_LOCK, { childLock: known<'ON' | 'OFF'>() });
export const ShutterContactStateSchema = state(StateType.SHUTTER_CONTACT, { value: known<ShutterContactValue>() });
export const BinarySwitchStateSchema = state(StateType.BINARY_SWITCH, { on: z.boolean() });
export const MultiLevelSwitchStateSchema = state(StateType.MULTI_LEVEL_SWITCH, { level: z.number() });
export const PowerMeterStateSchema = state(StateType.POWER_METER, {
  /** W */
  powerConsumption: z.number(),
  /** Wh since `energyConsumptionStartDate` */
  energyConsumption: z.number(),
});
export const CommunicationQualityStateSchema = state(StateType.COMMUNICATION_QUALITY, { quality: z.string() });

const STATE_SCHEMAS = {
  [StateType.TEMPERATURE_LEVEL]: TemperatureLevelStateSchema,
  [StateType.HUMIDITY_LEVEL]: HumidityLevelStateSchema,
  [StateType.VALVE_TAPPET]: ValveTappetStateSchema,
  [StateType.CLIMATE_CONTROL]: ClimateControlStateSchema,
  [StateType.TEMPERATURE_OFFSET]: TemperatureOffsetStateSchema,
  [StateType.CHILD_LOCK]: ChildLockStateSchema,
  [StateType.SHUTTER_CONTACT]: ShutterContactStateSchema,
  [StateType.BINARY_SWITCH]: BinarySwitchStateSchema,
  [StateType.MULTI_LEVEL_SWITCH]: MultiLevelSwitchStateSchema,
  [StateType.POWER_METER]: PowerMeterStateSchema,
  [StateType.COMMUNICATION_QUALITY]: CommunicationQualityStateSchema,
} satisfies { [T in StateType]: z.ZodType<{ '@type': T }> };

export type StateOf<T extends StateType> = z.infer<(typeof STATE_SCHEMAS)[T]>;

export type TemperatureLevelState = StateOf<StateType.TEMPERATURE_LEVEL>;
export type HumidityLevelState = StateOf<StateType.HUMIDITY_LEVEL>;
export type ValveTappetState = StateOf<StateType.VALVE_TAPPET>;
export type ClimateControlState = StateOf<StateType.CLIMATE_CONTROL>;
export type TemperatureOffsetState = StateOf<StateType.TEMPERATURE_OFFSET>;
export type ChildLockState = StateOf<StateType.CHILD_LOCK>;
export type ShutterContactState = StateOf<StateType.SHUTTER_CONTACT>;
export type BinarySwitchState = StateOf<StateType.BINARY_SWITCH>;
export type MultiLevelSwitchState = StateOf<StateType.MULTI_LEVEL_SWITCH>;
export type PowerMeterState = StateOf<StateType.POWER_METER>;
export type CommunicationQualityState = StateOf<StateType.COMMUNICATION_QUALITY>;

/** A service state as the controller sent it. Its shape depends on `@type`; narrow it with {@link isState}. */
export type ServiceState = { '@type': Known<StateType>; [key: string]: unknown };

export const ServiceStateSchema = z.looseObject({ '@type': known<StateType>() }) as z.ZodType<ServiceState>;

/** true if the state is of the given type and has the fields typed for it */
export const isState = <T extends StateType>(state: ServiceState | null | undefined, type: T): state is ServiceState & StateOf<T> =>
  state?.['@type'] === type && STATE_SCHEMAS[type].safeParse(state).success;
