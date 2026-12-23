import { ConfigService } from "@nestjs/config";
import { createServer, type AddressInfo, type Server } from "node:net";
import { SmtpEmailSender, toSendError } from "./smtp-email-sender";

const message = { to: "owner@example.com", subject: "Hello", text: "Plain", html: "<p>Rich</p>" };

/** The smallest server that speaks enough SMTP for one message. */
function smtpServer(rcptReply = "250 OK"): Promise<{ server: Server; port: number; received: () => string }> {
  let received = "";
  const server = createServer((socket) => {
    let inData = false;
    socket.write("220 test ESMTP\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      received += text;
      if (inData) {
        if (received.endsWith("\r\n.\r\n")) {
          inData = false;
          socket.write("250 queued\r\n");
        }
        return;
      }
      for (const line of text.split("\r\n").filter(Boolean)) {
        if (line === "DATA") {
          inData = true;
          socket.write("354 go\r\n");
        } else if (line.startsWith("RCPT")) socket.write(`${rcptReply}\r\n`);
        else if (line === "STARTTLS") socket.write("502 not supported\r\n");
        else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 OK\r\n");
      }
    });
    socket.on("error", () => undefined);
  });
  return new Promise((resolve) =>
    server.listen(0, "0.0.0.0", () =>
      resolve({ server, port: (server.address() as AddressInfo).port, received: () => received })
    )
  );
}

const senderFor = (email: object) => new SmtpEmailSender(new ConfigService({ app: { email } }));
const local = (port: number, host = "127.0.0.1") => ({ host, port, user: "", password: "", from: "Solar <alerts@example.com>" });

describe("SmtpEmailSender", () => {
  it("is off without a host", async () => {
    const sender = senderFor({ host: "", port: 587, user: "", password: "", from: "" });
    expect(sender.enabled).toBe(false);
    await expect(sender.send(message)).rejects.toThrow("not configured");
  });

  it("delivers a message over SMTP", async () => {
    const { server, port, received } = await smtpServer();
    await senderFor(local(port)).send(message);
    server.close();
    expect(received()).toContain("RCPT TO:<owner@example.com>");
    expect(received()).toContain("Subject: Hello");
    expect(received()).toContain("<p>Rich</p>");
  });

  it("reports a refused recipient without the address", async () => {
    const { server, port } = await smtpServer("550 no such user owner@example.com");
    const error = await senderFor(local(port)).send(message).catch((e: unknown) => e);
    server.close();
    expect(error).toMatchObject({ failure: "recipient_refused", message: "SMTP EENVELOPE 550" });
  });

  it("never sends unencrypted to another machine", async () => {
    const { server, port, received } = await smtpServer();
    // Resolves to this machine but is not a loopback name, so TLS is demanded and this server has none.
    await expect(senderFor(local(port, "127.0.0.2")).send(message)).rejects.toThrow("SMTP ETLS");
    server.close();
    expect(received()).not.toContain("MAIL FROM");
  });

  it("blames the recipient only for an answer to RCPT TO", () => {
    const failure = (error: object) => toSendError(error).failure;
    expect(failure({ code: "EENVELOPE", command: "RCPT TO", responseCode: 451 })).toBe("recipient_later");
    expect(failure({ code: "EENVELOPE", command: "MAIL FROM", responseCode: 553 })).toBe("server");
    expect(failure({ code: "EMESSAGE", command: "DATA", responseCode: 550 })).toBe("server");
    expect(failure({ code: "EAUTH", command: "AUTH PLAIN", responseCode: 535 })).toBe("server");
    expect(failure({ code: "ETIMEDOUT", command: "CONN", timeoutType: "SOCKET_TIMEOUT" })).toBe("timeout");
  });
});
