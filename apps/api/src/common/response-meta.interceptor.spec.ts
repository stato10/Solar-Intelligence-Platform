import { CallHandler, ExecutionContext } from "@nestjs/common";
import { lastValueFrom, of } from "rxjs";
import { ResponseMetaInterceptor } from "./response-meta.interceptor";

function run(body: unknown) {
  const handler: CallHandler = { handle: () => of(body) };
  return lastValueFrom(new ResponseMetaInterceptor().intercept({} as ExecutionContext, handler));
}

describe("ResponseMetaInterceptor", () => {
  it("stamps timestamp and version onto envelopes", async () => {
    const result = (await run({ success: true, data: [1] })) as { meta: Record<string, unknown> };
    expect(result.meta.version).toBe("v1");
    expect(typeof result.meta.timestamp).toBe("string");
  });

  it("keeps meta the controller set", async () => {
    const result = (await run({
      success: true,
      data: [],
      meta: { pagination: { page: 2 }, version: "v3" }
    })) as { meta: Record<string, unknown> };
    expect(result.meta).toMatchObject({ pagination: { page: 2 }, version: "v3" });
  });

  it("leaves non-envelope bodies alone", async () => {
    expect(await run("ok")).toBe("ok");
    expect(await run([1, 2])).toEqual([1, 2]);
  });
});
