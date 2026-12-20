import { useEffect, useRef } from "react";

import { store } from "../../app/store";
import { useDispatch } from "react-redux";
import { addOutput, Guild, setOutput } from "./outputSlice";

/**
 * Restores the last used output(s) once per launch, after the guild list
 * arrives from the main process. Only runs when the "Restore Last Output"
 * setting is enabled. Saved channels that are no longer available are
 * silently skipped, falling back to the default "This Computer" output.
 */
export function useRestoreLastOutput() {
  const dispatch = useDispatch();
  const restored = useRef(false);

  useEffect(() => {
    window.kenku.on("DISCORD_GUILDS", (args) => {
      // Only restore once per launch
      if (restored.current) {
        return;
      }
      const guilds: Guild[] = args[0];
      // An empty list means we're disconnected; wait for the real guild list
      if (guilds.length === 0) {
        return;
      }
      restored.current = true;

      const { restoreLastOutput, lastOutputs, multipleOutputsEnabled } =
        store.getState().settings;
      if (!restoreLastOutput || lastOutputs.length === 0) {
        return;
      }

      // Map channel id -> guild id to validate saved outputs and detect
      // same-guild conflicts (Discord only allows one channel per guild).
      const channelsToGuild: Record<string, string> = {};
      for (const guild of guilds) {
        for (const channel of guild.voiceChannels) {
          channelsToGuild[channel.id] = guild.id;
        }
      }

      const joinedGuilds = new Set<string>();
      for (const id of lastOutputs) {
        // "This Computer" is the default output on launch, nothing to restore
        if (id === "local") {
          continue;
        }
        // Silently skip channels that are no longer available
        const guildId = channelsToGuild[id];
        if (!guildId || joinedGuilds.has(guildId)) {
          continue;
        }
        joinedGuilds.add(guildId);

        if (multipleOutputsEnabled) {
          dispatch(addOutput(id));
        } else {
          // Single output mode: replace the default "This Computer" output
          dispatch(setOutput(id));
        }
        window.kenku.joinChannel(id);
      }
    });

    return () => {
      window.kenku.removeAllListeners("DISCORD_GUILDS");
    };
  }, [dispatch]);
}
