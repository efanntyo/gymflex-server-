import type { IncomingMessage } from 'node:http';

export interface Booking { id: string; classId: string; memberId: string }
export interface GymClass { id: string; title: string; capacity: number }
export interface ClassSummary extends GymClass { remaining: number }
export interface BookingStore {
  listClasses(): ClassSummary[];
  book(classId: string, memberId: string): Booking;
  cancel(id: string, memberId?: string): boolean;
  close(): void;
}
export type RouteHandler = (request: IncomingMessage, url: URL, memberId?: string) => Promise<[number, unknown]>;
export interface RouteSpec { [key: string]: RouteHandler | RouteSpec }
export interface HttpFailure extends Error { status?: number; retryAfter?: number; challenge?: string }
