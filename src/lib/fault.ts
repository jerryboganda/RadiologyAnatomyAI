export class ApiError extends Error { constructor(message: string, public code: 'offline' | 'server' | 'declined' | 'invalid' | 'conflict' | 'auth' = 'server', public field?: string) { super(message) } }
export const OFFLINE = 'You are offline. Nothing was lost; try again when you are back.', DOWN = 'The server did not answer. Your changes are still here.'
