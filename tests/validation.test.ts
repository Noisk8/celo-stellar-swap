import { describe, expect, it } from "vitest";
import {
  isEvmAddress,
  isStellarAddress,
  maskAddress,
  maskBreBKey,
  normalizeBreBKeyInput,
  redactForLog,
  validateBreBKey,
} from "@/lib/validation";

describe("validation y enmascarado", () => {
  it("valida llaves Bre-B", () => {
    expect(validateBreBKey("@alphamunKey01")).toEqual({ ok: true, key: "@alphamunKey01" });
    expect(validateBreBKey("alphamunKey01")).toEqual({ ok: true, key: "@alphamunKey01" });
    expect(validateBreBKey("@")).toMatchObject({ ok: false });
    expect(validateBreBKey("@a")).toMatchObject({ ok: false });
    expect(validateBreBKey("@con espacio")).toMatchObject({ ok: false });
    expect(validateBreBKey("@x".repeat(70))).toMatchObject({ ok: false });
  });

  it("enmascara llaves y direcciones (nunca expone el valor completo)", () => {
    const masked = maskBreBKey("@alphamunKey01");
    expect(masked).toBe("@alp***01");
    expect(masked).not.toContain("hamunKey");
    expect(maskBreBKey("@ab")).toBe("@***");
    expect(maskAddress("0x8a567e2ae79ca692bd748ab832081c45de4041ea")).toBe("0x8a56…41ea");
    expect(normalizeBreBKeyInput("  hola  ")).toBe("@hola");
  });

  it("valida direcciones", () => {
    expect(isEvmAddress("0x8a567e2ae79ca692bd748ab832081c45de4041ea")).toBe(true);
    expect(isEvmAddress("0x123")).toBe(false);
    expect(isStellarAddress("GCGE2IAC24HEBUTFUFEQ6KMKSAD7FTBKT3UYXCKLPYYG4U32FFIWNTXC")).toBe(true);
    expect(isStellarAddress("SCGE2IAC24HEBUTFUFEQ6KMKSAD7FTBKT3UYXCKLPYYG4U32FFIWNTXC")).toBe(false);
  });

  it("redacta campos sensibles antes de loguear", () => {
    const redacted = redactForLog({
      account: "GABC",
      brebKey: "@secreta",
      bank_account_number: "@secreta",
      token: "jwt-token",
      nested: "se conserva",
    });
    expect(redacted.brebKey).toBe("[REDACTED]");
    expect(redacted.bank_account_number).toBe("[REDACTED]");
    expect(redacted.token).toBe("[REDACTED]");
    expect(redacted.account).toBe("GABC");
    expect(JSON.stringify(redacted)).not.toContain("@secreta");
    expect(JSON.stringify(redacted)).not.toContain("jwt-token");
  });
});
