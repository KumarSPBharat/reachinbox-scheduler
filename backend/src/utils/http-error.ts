/** An error that carries an HTTP status code. Thrown in services, turned into JSON by the error middleware. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
