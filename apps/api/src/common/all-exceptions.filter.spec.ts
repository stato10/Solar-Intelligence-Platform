import { ArgumentsHost, BadRequestException, Logger, NotFoundException } from "@nestjs/common";
import { AllExceptionsFilter } from "./all-exceptions.filter";

function hostFor() {
  const response = {
    locals: { correlationId: "corr-1" },
    headersSent: false,
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
  };
  const request = { method: "GET", originalUrl: "/api/v1/things" };
  const host = {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response })
  } as unknown as ArgumentsHost;
  return { host, response };
}

describe("AllExceptionsFilter", () => {
  const filter = new AllExceptionsFilter();
  // The filter logs 5xx errors with their stack; keep test output clean.
  beforeAll(() => Logger.overrideLogger(false));

  it("keeps Nest's body for HTTP errors and adds the correlation id", () => {
    const { host, response } = hostFor();
    filter.catch(new BadRequestException(["name must be a string"]), host);
    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: ["name must be a string"],
        error: "Bad Request",
        correlationId: "corr-1",
        path: "/api/v1/things"
      })
    );
  });

  it("maps Prisma 'record not found' to 404", () => {
    const { host, response } = hostFor();
    const prismaError = Object.assign(new Error("No record"), {
      name: "PrismaClientKnownRequestError",
      code: "P2025"
    });
    filter.catch(prismaError, host);
    expect(response.status).toHaveBeenCalledWith(404);
  });

  it("hides internals of unexpected errors", () => {
    const { host, response } = hostFor();
    filter.catch(new Error("connection to db-internal:5432 refused"), host);
    expect(response.status).toHaveBeenCalledWith(500);
    const body = response.json.mock.calls[0][0];
    expect(body.message).toBe("Internal server error");
    expect(JSON.stringify(body)).not.toContain("db-internal");
  });

  it("does not write twice when headers were already sent", () => {
    const { host, response } = hostFor();
    response.headersSent = true;
    filter.catch(new NotFoundException(), host);
    expect(response.json).not.toHaveBeenCalled();
  });
});
