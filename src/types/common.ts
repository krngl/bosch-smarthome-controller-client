import { z } from 'zod';

/**
 * A string the controller fills from a set that grows with its firmware and the devices it supports: typed with the values known
 * here, but any other value passes, so a firmware update doesn't break parsing.
 */
export type Known<T extends string> = T | (string & {});

export const known = <T extends string>() => z.string() as unknown as z.ZodType<Known<T>, string>;

/** an optional vendor field, normalized to null when missing */
export const nullish = <T extends z.ZodType>(schema: T) => schema.nullish().transform((value) => value ?? null);
