import { connect } from 'cloudflare:sockets';

// Minimal SMTP client over the Workers TCP socket (`cloudflare:sockets`): port 465 opens TLS directly
// (secureTransport 'on'), port 587 starts plaintext and upgrades through STARTTLS (socket.startTls()).
// AUTH LOGIN only. The message is built as multipart/alternative (text + HTML), 8bit bodies, headers
// UTF-8 with RFC 2047 encoded-words where a value is not pure ASCII.
//
// The wire itself is a state machine over two callables (send/recvLine) so the protocol can be unit
// tested against a fake socket without the Workers runtime.

export type SmtpErrorCode = 'SMTP_CONNECT' | 'SMTP_AUTH' | 'SMTP_SEND';

export class SmtpError extends Error {
  constructor(
    readonly code: SmtpErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SmtpError';
  }
}

/** What the client needs from a socket: write a CRLF-terminated line and read one reply line. */
export type SmtpWire = {
  send: (line: string) => Promise<void> | void;
  /** Next CRLF-terminated line from the server; null on closed connection. */
  recvLine: () => Promise<string | null>;
  close: () => Promise<void> | void;
  /** Upgrades the wire to TLS (STARTTLS); returns the wire to keep using. */
  startTls?: () => Promise<SmtpWire> | SmtpWire;
};

export type SmtpMessage = {
  /** Bare envelope recipient(s). */
  to: string[];
  /** RFC 5322 From value, e.g. `"Shop" <shop@example.com>` or `shop@example.com`. */
  from: string;
  subject: string;
  text: string;
  html: string;
};

export type SmtpOptions = {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  /** 'tls' = direct TLS (465); 'starttls' = plaintext then STARTTLS (587). Default by port. */
  tls?: 'tls' | 'starttls';
  /** Injected for tests; default uses cloudflare:sockets. */
  openWire?: (host: string, port: number, secure: boolean, wantStartTls?: boolean) => Promise<SmtpWire>;
  /** Wall-clock deadline for the whole conversation (connect + greeting + envelope + body). Without it a server that accepts the TCP connection and then stalls pins the sending task forever. Default 30 s. */
  timeoutMs?: number;
};

const CRLF = '\r\n';
const LINE_CAP = 64 * 1024;

const base64 = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

/** RFC 2047 encoded-word when the value carries non-ASCII; ASCII passes through quoted only when needed. */
export const encodeHeaderValue = (value: string): string => {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${base64(value)}?=`;
};

/** `Name <addr>` -> encoded display name; a bare address stays bare. */
const encodeAddress = (value: string): string => {
  const match = /^\s*([^<]*?)\s*<([^<>]+)>\s*$/.exec(value);
  if (!match) return encodeHeaderValue(value);
  const [, name, addr] = match;
  return name ? `${encodeHeaderValue(name)} <${addr}>` : `<${addr}>`;
};

const envelopeFrom = (from: string): string => {
  const match = /<([^<>]+)>/.exec(from);
  return match ? match[1] : from.trim();
};

/** dot-stuffing per RFC 5321 §4.5.2 */
const stuffDots = (body: string): string =>
  body
    .replace(/\r\n|\r|\n/g, CRLF)
    .split(CRLF)
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join(CRLF);

export const buildMimeMessage = (msg: SmtpMessage, boundary = `f1genz-${crypto.randomUUID().replaceAll('-', '')}`): string => {
  const headers = [
    `From: ${encodeAddress(msg.from)}`,
    `To: ${msg.to.map(encodeAddress).join(', ')}`,
    `Subject: ${encodeHeaderValue(msg.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const textPart = [`--${boundary}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', '', msg.text].join(CRLF);
  const htmlPart = [`--${boundary}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', '', msg.html].join(CRLF);
  return [...headers, '', textPart, htmlPart, `--${boundary}--`, ''].join(CRLF);
};

type Reply = { code: number; text: string };

const readReply = async (wire: SmtpWire, stage: SmtpErrorCode): Promise<Reply> => {
  const lines: string[] = [];
  for (;;) {
    const line = await wire.recvLine();
    if (line === null) throw new SmtpError(stage, 'SMTP connection closed by server');
    lines.push(line);
    // Multiline replies carry '<code>-text' until the final '<code> text'.
    if (!/^\d{3}-/.test(line)) break;
  }
  const last = lines[lines.length - 1];
  const code = Number.parseInt(last.slice(0, 3), 10);
  if (!Number.isFinite(code)) throw new SmtpError(stage, `Malformed SMTP reply: ${last.slice(0, 80)}`);
  return { code, text: lines.join('\n') };
};

const command = async (wire: SmtpWire, stage: SmtpErrorCode, line: string | null, expect: readonly number[], what: string): Promise<Reply> => {
  if (line !== null) await wire.send(`${line}${CRLF}`);
  const reply = await readReply(wire, stage);
  if (!expect.includes(reply.code)) throw new SmtpError(stage, `${what} rejected: ${reply.text.split('\n')[0]}`);
  return reply;
};

const streamWire = (socket: Socket, serverHostname?: string): SmtpWire => {
  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let buffered = '';
  const wire: SmtpWire = {
    send: async (line) => {
      await writer.write(encoder.encode(line));
    },
    recvLine: async () => {
      for (;;) {
        const idx = buffered.indexOf('\n');
        if (idx >= 0) {
          const line = buffered.slice(0, idx).replace(/\r$/, '');
          buffered = buffered.slice(idx + 1);
          return line;
        }
        const { value, done } = await reader.read();
        if (done) return buffered ? buffered : null;
        buffered += decoder.decode(value, { stream: true });
        if (buffered.length > LINE_CAP) throw new SmtpError('SMTP_CONNECT', 'SMTP reply line too long');
      }
    },
    close: async () => {
      try {
        await socket.close();
      } catch {
        // Closing an already-dead socket throws in some runtimes; the conversation is over either way.
      }
    },
    startTls: () => streamWire(socket.startTls(serverHostname ? { expectedServerHostname: serverHostname } : undefined), serverHostname),
  };
  return wire;
};

const SMTP_ALLOWED_PORTS = new Set([465, 587, 2525]);
const SMTP_HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const PRIVATE_OR_LOCAL_HOST_RE =
  /^(?:localhost|.*\.localhost|.*\.local|.*\.internal|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?|\[?f[cd][0-9a-f]{2}:|\[?fe80:)/i;

const assertNoControlChars = (value: string, label: string): void => {
  if (/[\r\n\0]/.test(value)) {
    throw new SmtpError('SMTP_SEND', `Invalid ${label}: control characters are forbidden`);
  }
};

const assertSafeSmtpTarget = (host: string, port: number): void => {
  const cleanHost = host.trim();
  assertNoControlChars(cleanHost, 'SMTP host');
  if (!SMTP_HOSTNAME_RE.test(cleanHost) || PRIVATE_OR_LOCAL_HOST_RE.test(cleanHost)) {
    throw new SmtpError('SMTP_CONNECT', `Disallowed SMTP host: ${cleanHost}`);
  }
  if (!SMTP_ALLOWED_PORTS.has(port)) {
    throw new SmtpError('SMTP_CONNECT', `Disallowed SMTP port: ${port} (allowed: 465, 587, 2525)`);
  }
};

const defaultOpenWire = async (host: string, port: number, secure: boolean, wantStartTls: boolean): Promise<SmtpWire> => {
  assertSafeSmtpTarget(host, port);
  try {
    const transport = secure ? 'on' : wantStartTls ? 'starttls' : 'off';
    const socket = connect({ hostname: host, port }, { secureTransport: transport, allowHalfOpen: false });
    return streamWire(socket, host);
  } catch (error) {
    throw new SmtpError('SMTP_CONNECT', `Cannot connect to ${host}:${port}: ${error instanceof Error ? error.message : String(error)}`);
  }
};

/** Sends one message over a fresh connection. Any failure leaves the socket closed. */
const sendSmtpOnce = async (options: SmtpOptions, msg: SmtpMessage): Promise<void> => {
  assertNoControlChars(options.host, 'SMTP host');
  assertNoControlChars(msg.from, 'From header');
  assertNoControlChars(msg.subject, 'Subject header');
  for (const rcpt of msg.to) assertNoControlChars(rcpt, 'To header');
  const secure = options.tls ? options.tls === 'tls' : options.port === 465;
  const wantStartTls = !secure;
  const openWire = options.openWire ?? defaultOpenWire;
  let wire: SmtpWire;
  try {
    wire = await openWire(options.host, options.port, secure, wantStartTls);
  } catch (error) {
    if (error instanceof SmtpError) throw error;
    throw new SmtpError('SMTP_CONNECT', `Cannot connect to ${options.host}:${options.port}: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    // Server greeting.
    await command(wire, 'SMTP_CONNECT', null, [220], 'SMTP greeting');
    await command(wire, 'SMTP_CONNECT', `EHLO ${options.host}`, [250], 'EHLO');
    if (wantStartTls) {
      if (!wire.startTls) throw new SmtpError('SMTP_CONNECT', 'STARTTLS is required but the transport cannot upgrade');
      await command(wire, 'SMTP_CONNECT', 'STARTTLS', [220], 'STARTTLS');
      wire = await wire.startTls();
      await command(wire, 'SMTP_CONNECT', `EHLO ${options.host}`, [250], 'EHLO after STARTTLS');
    }
    if (options.user) {
      await command(wire, 'SMTP_AUTH', 'AUTH LOGIN', [334], 'AUTH LOGIN');
      await command(wire, 'SMTP_AUTH', base64(options.user), [334], 'AUTH username');
      await command(wire, 'SMTP_AUTH', base64(options.pass ?? ''), [235], 'AUTH password');
    }
    await command(wire, 'SMTP_SEND', `MAIL FROM:<${envelopeFrom(msg.from)}>`, [250], 'MAIL FROM');
    for (const rcpt of msg.to) {
      await command(wire, 'SMTP_SEND', `RCPT TO:<${envelopeFrom(rcpt)}>`, [250, 251], 'RCPT TO');
    }
    await command(wire, 'SMTP_SEND', 'DATA', [354], 'DATA');
    await wire.send(`${stuffDots(buildMimeMessage(msg))}${CRLF}.${CRLF}`);
    await command(wire, 'SMTP_SEND', null, [250], 'message body');
    try {
      await command(wire, 'SMTP_SEND', 'QUIT', [221], 'QUIT');
    } catch {
      // A server that closes instead of answering QUIT has already accepted the mail.
    }
  } finally {
    await wire.close();
  }
};

const SMTP_DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Sends one message under a wall-clock deadline. The CF socket `connect()` and `reader.read()` carry no timeout,
 * so a black-holed server otherwise pins the DO task forever and wedges every other task behind it. On timeout the
 * wire is closed best-effort and the task sees a retryable SMTP_SEND failure.
 */
export const sendSmtp = async (options: SmtpOptions, msg: SmtpMessage): Promise<void> => {
  const timeoutMs = options.timeoutMs ?? SMTP_DEFAULT_TIMEOUT_MS;
  // Executor form is required: the project targets ES2022/ES2023, where Promise.withResolvers does not exist.
  const timerCleanup: { close?: () => Promise<void> } = {};
  let cancelTimer = () => {};
  const deadline = new Promise<never>((_, reject) => {
    const timer = setTimeout(() => {
      void timerCleanup.close?.();
      reject(new SmtpError('SMTP_SEND', `SMTP conversation timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    cancelTimer = () => clearTimeout(timer);
  });
  const send = (async () => {
    const wireTracker: SmtpOptions = {
      ...options,
      openWire: async (host, port, secure, wantStartTls = false) => {
        const wire = await (options.openWire ?? defaultOpenWire)(host, port, secure, wantStartTls);
        timerCleanup.close = async () => {
          await wire.close();
        };
        return wire;
      },
    };
    await sendSmtpOnce(wireTracker, msg);
  })();
  // After the deadline wins, the conversation keeps running uninterruptibly in the background; its later
  // settlement (almost always a failure) must not surface as an unhandled rejection in the isolate.
  send.catch(() => undefined);
  try {
    await Promise.race([send, deadline]);
  } finally {
    // A pending timer keeps the Durable Object invocation open and billed until it fires.
    cancelTimer();
  }
};
