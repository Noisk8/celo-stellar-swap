import { afterEach, describe, expect, it, vi } from "vitest";
import { getServerConfig, resetServerConfigCache } from "@/lib/config";
import { VankOffRampProvider, resetVankCaches } from "@/lib/providers/offramp/vank-offramp";

const originalFetch = globalThis.fetch;
const issuer = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const savedEnv = {
  APP_MODE: process.env.APP_MODE,
  VANK_BASE_URL: process.env.VANK_BASE_URL,
  VANK_SELL_DELIVERY_METHOD: process.env.VANK_SELL_DELIVERY_METHOD,
};

afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  resetVankCaches();
  resetServerConfigCache();
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const anchorToml = `WEB_AUTH_ENDPOINT = "https://anchor.example/auth"\nTRANSFER_SERVER = "https://anchor.example/sep6"\nANCHOR_QUOTE_SERVER = "https://anchor.example/sep38"\n[[CURRENCIES]]\ncode = "USDC"\nissuer = "${issuer}"`;
const validResponse = {
  sell_asset: `stellar:USDC:${issuer}`,
  buy_asset: "iso4217:COP",
  sell_amount: "1.2300000",
  buy_amount: "5000.00",
  expires_at: "2030-01-02T03:04:05Z",
};

function configureTestEnvironment() {
  process.env.APP_MODE = "demo";
  process.env.VANK_BASE_URL = "https://anchor.example";
  process.env.VANK_SELL_DELIVERY_METHOD = "breb";
  resetServerConfigCache();
  resetVankCaches();
}

function stubAnchor(response: Record<string, unknown>) {
  let count = 0;
  vi.stubGlobal("fetch", vi.fn(async () => {
    count += 1;
    return count === 1 ? new Response(anchorToml) : Response.json(response);
  }));
  return () => count;
}

describe("cotización SEP-38 de VANK", () => {
  it("vende USDC por COP, codifica Bre-B y conserva montos exactos y vencimiento", async () => {
    configureTestEnvironment();
    const requests: Request[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      if (requests.length === 1) {
        return new Response(anchorToml, { status: 200 });
      }
      return Response.json({
        sell_asset: "stellar:USDC:" + issuer,
        buy_asset: "iso4217:COP",
        sell_amount: "1.2300000",
        buy_amount: "5000.00",
        price: "4065.04",
        fee: { total: "25.00", asset: "iso4217:COP" },
        expires_at: "2030-01-02T03:04:05Z",
      });
    }) as typeof fetch;

    const quote = await new VankOffRampProvider(getServerConfig()).quote(12_300_000n, "@alphamunKey01");
    const posted = JSON.parse(await requests[1].text()) as Record<string, string>;
    expect(requests[1].headers.get("content-type")).toBe("application/json");
    expect(posted.sell_asset).toBe(`stellar:USDC:${issuer}`);
    expect(posted.buy_asset).toBe("iso4217:COP");
    expect(posted.sell_amount).toBe("1.23");
    expect(posted.sell_delivery_method).toBe("breb");
    expect(posted).not.toHaveProperty("buy_delivery_method");
    expect(quote.amountInUsdc).toBe("12300000");
    expect(quote.amountOutCop).toBe("500000");
    expect(quote.feeBps).toBe(50);
    expect(quote.rateNum).toBe("50000000000");
    expect(quote.rateDen).toBe("12300000");
    expect(quote.expiresAt).toBe(Date.parse("2030-01-02T03:04:05Z"));
  });

  it.each([
    ["activos distintos", { ...validResponse, buy_asset: "iso4217:USD" }],
    ["monto de entrada distinto", { ...validResponse, sell_amount: "1.24" }],
    ["pago cero", { ...validResponse, buy_amount: "0" }],
    ["vencimiento inválido", { ...validResponse, expires_at: "invalid" }],
    ["vencimiento ausente", { ...validResponse, expires_at: undefined }],
    ["monto mal formado", { ...validResponse, buy_amount: "abc" }],
    ["monto numérico", { ...validResponse, buy_amount: 5000 }],
  ])("rechaza %s tras exactamente dos solicitudes", async (_label, response) => {
    configureTestEnvironment();
    const requestCount = stubAnchor(response);
    await expect(new VankOffRampProvider(getServerConfig()).quote(12_300_000n, "@alphamunKey01")).rejects.toThrow();
    expect(requestCount()).toBe(2);
  });
});
