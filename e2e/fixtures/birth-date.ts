/** A repeatable age for fixtures under the default role age policy. */
export function birthdayAt(age: number) {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - age);
  return date.toISOString().slice(0, 10);
}
