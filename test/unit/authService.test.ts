// Unit tests for the auth service - hashing, registering, login and
// token resolution, tested directly with no HTTP and no server.

import { expect } from "chai";

import { findUserByEmail, resetStore } from "../../src/data/store";
import { HttpError } from "../../src/errors";
import {
  ensureAdminUser,
  login,
  register,
  userForToken,
} from "../../src/services/authService";

describe("auth service", () => {
  beforeEach(() => {
    resetStore();
  });

  const validInput = {
    name: "Test User",
    email: "test@example.com",
    password: "super-secret-9",
  };

  describe("register", () => {
    it("creates a student user and returns a token + public user", () => {
      const result = register(validInput);
      expect(result.token).to.match(/^[\da-f]{64}$/);
      expect(result.user.role).to.equal("student");
      expect(result.user.email).to.equal("test@example.com");
      // The hash must never leak through the public shape.
      expect(result.user).to.not.have.property("passwordHash");
    });

    it("salts passwords: same password twice, different stored hashes", () => {
      register(validInput);
      register({ ...validInput, email: "other@example.com" });
      const first = findUserByEmail("test@example.com")?.passwordHash;
      const second = findUserByEmail("other@example.com")?.passwordHash;
      expect(first).to.be.a("string").and.not.equal(second);
      // And neither contains the password itself.
      expect(first).to.not.contain("super-secret-9");
    });

    it("rejects a duplicate email with 409", () => {
      register(validInput);
      expect(() => register(validInput))
        .to.throw(HttpError)
        .with.property("status", 409);
    });
  });

  describe("login", () => {
    it("returns a token for correct credentials", () => {
      const registered = register(validInput);
      const result = login(validInput.email, validInput.password);
      expect(result.user.id).to.equal(registered.user.id);
      expect(result.token).to.match(/^[\da-f]{64}$/);
    });

    it("issues a fresh token on every login (two logins differ)", () => {
      register(validInput);
      const first = login(validInput.email, validInput.password).token;
      const second = login(validInput.email, validInput.password).token;
      expect(first).to.not.equal(second);
    });

    it("rejects a wrong password with 401", () => {
      register(validInput);
      expect(() => login(validInput.email, "totally-wrong-pass"))
        .to.throw(HttpError)
        .with.property("status", 401);
    });

    it("uses the SAME message for unknown email and wrong password", () => {
      register(validInput);
      let unknownEmailMessage = "";
      let wrongPasswordMessage = "";
      try {
        login("nobody@example.com", validInput.password);
      } catch (error) {
        unknownEmailMessage = (error as HttpError).message;
      }
      try {
        login(validInput.email, "totally-wrong-pass");
      } catch (error) {
        wrongPasswordMessage = (error as HttpError).message;
      }
      expect(unknownEmailMessage).to.equal(wrongPasswordMessage);
    });
  });

  describe("userForToken", () => {
    it("resolves a valid token to the public user", () => {
      const { token, user } = register(validInput);
      const resolved = userForToken(token);
      expect(resolved?.id).to.equal(user.id);
      expect(resolved).to.not.have.property("passwordHash");
    });

    it("returns undefined for an unknown token", () => {
      register(validInput);
      expect(userForToken("not-a-real-token")).to.equal(undefined);
    });

    it("returns undefined for the empty string", () => {
      expect(userForToken("")).to.equal(undefined);
    });
  });

  describe("ensureAdminUser", () => {
    it("creates an admin once and skips afterwards", () => {
      expect(ensureAdminUser("admin@example.com", "admin-password-1")).to.equal(
        true,
      );
      // Second call must NOT throw (a plain re-create would hit the
      // UNIQUE email constraint) and reports that nothing changed.
      expect(ensureAdminUser("admin@example.com", "different-pass")).to.equal(
        false,
      );
      const admin = findUserByEmail("admin@example.com");
      expect(admin?.role).to.equal("admin");
    });
  });
});
