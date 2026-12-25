/* What a child service needs from the machine. Nothing else is passed on, so a
   key exported in the shell never reaches the tested app. */
const SYSTEM_VARIABLES = [
  'PATH', 'Path', 'HOME', 'USERPROFILE', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'TZ',
];

/** Replace this process's environment with the system variables plus `values`. */
export function restrictEnvTo(values) {
  const system = Object.fromEntries(
    SYSTEM_VARIABLES.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]),
  );
  for (const name of Object.keys(process.env)) delete process.env[name];
  Object.assign(process.env, system, values);
}
