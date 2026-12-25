export class AppError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) { super(message); }
}
export const bad = (message: string, fields?: Record<string, string>): never => { throw new AppError(400, message, fields); };
export const assert: (cond: unknown, message: string, status?: number) => asserts cond = (cond, message, status = 400) => { if (!cond) throw new AppError(status, message); };
