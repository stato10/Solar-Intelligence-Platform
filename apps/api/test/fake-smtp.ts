import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";

export interface ReceivedMail {
  to: string[];
  /** Raw message with quoted-printable line breaks and characters decoded. */
  body: string;
}

function decode(raw: string): string {
  const bytes = raw.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return Buffer.from(bytes, "latin1").toString("utf8");
}

/** The smallest SMTP server that accepts a message, so tests run the real sender. */
export class FakeSmtp {
  readonly mails: ReceivedMail[] = [];
  /** Refuse recipients, as a server over its quota does. */
  refuse = false;
  private readonly server: Server = createServer((socket) => {
    let to: string[] = [];
    let data: string | null = null;
    let buffer = "";
    socket.on("error", () => socket.destroy());
    socket.write("220 fake\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      for (let end = buffer.indexOf("\r\n"); end >= 0; end = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== null) {
          if (line !== ".") {
            data += `${line}\r\n`;
            continue;
          }
          this.mails.push({ to, body: decode(data) });
          to = [];
          data = null;
          socket.write("250 queued\r\n");
        } else if (/^RCPT TO:/i.test(line)) {
          if (this.refuse) socket.write("452 over quota\r\n");
          else {
            to.push(line.replace(/^RCPT TO:<(.*)>.*$/i, "$1"));
            socket.write("250 ok\r\n");
          }
        } else if (/^DATA/i.test(line)) {
          data = "";
          socket.write("354 go\r\n");
        } else if (/^QUIT/i.test(line)) socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });

  async start(): Promise<number> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    return (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    await new Promise((resolve) => this.server.close(resolve));
  }
}
