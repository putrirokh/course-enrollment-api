// UNIT tests for the error handler.
//
// These are the purest unit tests in the project: no HTTP, no server.
// We call the middleware function directly with small fake objects
// ("test doubles") and assert on what it did. This proves the logic
// in isolation; endpoint tests later prove it works through Express.

import { expect } from "chai";
import type { NextFunction, Request, Response } from "express";

import { HttpError } from "../../src/errors";
import { errorHandler } from "../../src/middleware/errorHandler";

/** Minimal stand-in for Express's Response object. */
function fakeResponse() {
  return {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
}

describe("errorHandler middleware", () => {
  it("maps HttpError to its status code and message", () => {
    const res = fakeResponse();
    errorHandler(
      new HttpError(404, "course not found"),
      {} as unknown as Request,
      res as unknown as Response,
      (() => {}) as unknown as NextFunction,
    );
    expect(res.statusCode).to.equal(404);
    expect(res.body).to.deep.equal({ error: "course not found" });
  });

  it("returns a generic 500 for unexpected errors", () => {
    const res = fakeResponse();
    errorHandler(
      new Error("boom: secret internals"),
      {} as unknown as Request,
      res as unknown as Response,
      (() => {}) as unknown as NextFunction,
    );
    expect(res.statusCode).to.equal(500);
    expect(res.body).to.deep.equal({ error: "Internal server error" });
    // The caller must never see internal error details.
    expect(JSON.stringify(res.body)).to.not.include("boom");
  });

  it("answers 400 for malformed JSON bodies (body-parser errors)", () => {
    const res = fakeResponse();
    // body-parser throws a SyntaxError and attaches status: 400 -
    // exactly what a malformed JSON request produces over HTTP.
    const parseError = Object.assign(
      new SyntaxError("Unexpected end of JSON input"),
      { status: 400 },
    );
    errorHandler(
      parseError,
      {} as unknown as Request,
      res as unknown as Response,
      (() => {}) as unknown as NextFunction,
    );
    expect(res.statusCode).to.equal(400);
    expect(res.body).to.deep.equal({ error: "invalid request body" });
  });
});
