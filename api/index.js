// Single Vercel Function; vercel.json rewrites /api/* here. The original path stays in request.url.
import { handle } from '../lib/api.js';

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
