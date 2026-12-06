class AuthenticationError extends Error {
  constructor(public readonly status: number) {
    super(`Controller rejected the client certificate [status="${status}"]`);

    this.name = this.constructor.name;

    Error.captureStackTrace(this, this.constructor);
    Object.setPrototypeOf(this, AuthenticationError.prototype);
  }
}

class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly errorCode?: string,
  ) {
    super(`API request failed [status="${status}", errorCode="${errorCode}"]`);

    this.name = this.constructor.name;

    Error.captureStackTrace(this, this.constructor);
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

class JsonRpcError extends Error {
  constructor(
    public readonly method: string,
    public readonly code?: number,
    public readonly rpcMessage?: string,
  ) {
    super(`JSON-RPC call "${method}" failed [code="${code}", message="${rpcMessage}"]`);

    this.name = this.constructor.name;

    Error.captureStackTrace(this, this.constructor);
    Object.setPrototypeOf(this, JsonRpcError.prototype);
  }
}

export { ApiError, AuthenticationError, JsonRpcError };
