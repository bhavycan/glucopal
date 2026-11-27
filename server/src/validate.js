import { HttpError } from './errors.js';

/** Parse `data` with a zod schema or throw a 400 HttpError with dotted-path field messages. */
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const fields = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    if (!fields[key]) fields[key] = issue.message;
  }
  throw new HttpError(400, 'Please check the highlighted fields', fields);
}
