// HttpError: one class for every EXPECTED failure (bad input,
// not found, rule violation). Route and service code just throw it
// with the right status code and the central error handler turns it
// into a JSON response. Unexpected errors (real bugs) are NOT thrown
// as HttpError - the handler treats those as 500s.

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
