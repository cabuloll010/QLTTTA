type LogPayload = Record<string, unknown>;

function write(level: 'info' | 'warn' | 'error', message: string, payload?: LogPayload): void {
  const entry = {
    time: new Date().toISOString(),
    level,
    message,
    ...(payload ?? {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (message: string, payload?: LogPayload) => write('info', message, payload),
  warn: (message: string, payload?: LogPayload) => write('warn', message, payload),
  error: (message: string, payload?: LogPayload) => write('error', message, payload),
};
