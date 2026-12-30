import mongoose, { Model, Schema } from 'mongoose';
import { current } from './database';

// Existing schemas register once. Each operation uses the connection of the
// calling Durable Object, even if multiple objects share one JS isolate.
mongoose.set('strictQuery', true);
mongoose.set('autoCreate', false);
mongoose.set('autoIndex', false);
export { Schema };
export function model<T>(name: string, schema: Schema<T>) {
  const base = mongoose.model<T>(name, schema);
  const bound = (): Model<T> => current().db.model<T>(name);
  return new Proxy(base, {
    construct(_target, args) { return Reflect.construct(bound(), args); },
    get(_target, key) {
      const target = bound();
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
}
export default {
  model, models: {}, Schema, Types: mongoose.Types,
  get connection() { return current().db; }
};
