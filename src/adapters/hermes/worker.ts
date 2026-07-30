import { createInterface } from 'node:readline';
import { redactSecrets } from '../../core/config.js';
import { MiGateway } from '../../core/gateway.js';
import type { MiLogger } from '../../core/types.js';
import { protocolError, type HermesOutput } from './protocol.js';
import { HermesWorkerRuntime } from './worker-runtime.js';

export async function runHermesWorker(
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): Promise<void> {
  let runtime: HermesWorkerRuntime;
  const write = (message: HermesOutput) => {
    output.write(`${JSON.stringify(message)}\n`);
  };
  const gateway = new MiGateway({
    deliverInbound: (message) => runtime.deliverInbound(message),
  }, {
    hostName: 'hermes',
    logger: stderrLogger,
  });
  runtime = new HermesWorkerRuntime(gateway, write);
  const reader = createInterface({ input, crlfDelay: Infinity, terminal: false });
  let queue = Promise.resolve();

  reader.on('line', (line) => {
    queue = queue.then(async () => {
      let request: unknown;
      try {
        request = JSON.parse(line);
      } catch {
        write(protocolError('unknown', {
          code: 'MALFORMED_JSON',
          message: 'Input line must be valid JSON',
          retryable: false,
        }));
        return;
      }
      const response = await runtime.handle(request);
      write(response);
      if (isShutdown(request)) reader.close();
    }).catch(() => {
      write(protocolError('unknown', {
        code: 'INTERNAL_ERROR',
        message: 'Worker failed to process the request',
        retryable: false,
      }));
    });
  });

  const close = () => reader.close();
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  try {
    await new Promise<void>((resolve) => reader.once('close', resolve));
    await queue;
    await runtime.shutdown();
  } finally {
    process.removeListener('SIGINT', close);
    process.removeListener('SIGTERM', close);
  }
}

const stderrLogger: MiLogger = {
  debug: (message, details) => log('debug', message, details),
  info: (message, details) => log('info', message, details),
  warn: (message, details) => log('warn', message, details),
  error: (message, details) => log('error', message, details),
};

function log(
  level: string,
  message: string,
  details?: Record<string, unknown>,
): void {
  process.stderr.write(
    `[migpt-worker] ${level}: ${message}${details ? ` ${JSON.stringify(redactSecrets(details))}` : ''}\n`,
  );
}

function isShutdown(value: unknown): boolean {
  return value !== null
    && typeof value === 'object'
    && 'type' in value
    && value.type === 'shutdown';
}
