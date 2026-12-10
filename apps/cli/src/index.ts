/**
 * @plinth/cli - Command line interface for Plinth
 * 
 * Commands: replay, validate, hash
 */

/** CLI command definition */
export interface Command {
  name: string;
  description: string;
  run: (args: string[]) => Promise<number>;
}

/** Placeholder commands */
export const commands: Command[] = [
  {
    name: "version",
    description: "Print version information",
    run: async () => {
      console.log("plinth v0.0.1");
      return 0;
    },
  },
  {
    name: "hash",
    description: "Compute hash of a GLB file",
    run: async (args) => {
      if (args.length === 0) {
        console.error("Usage: plinth hash <file.glb>");
        return 1;
      }
      console.log(`Would hash: ${args[0]}`);
      return 0;
    },
  },
];

/** Get command by name */
export function getCommand(name: string): Command | undefined {
  return commands.find(c => c.name === name);
}
