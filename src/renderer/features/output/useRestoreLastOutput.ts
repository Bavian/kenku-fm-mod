import { useEffect, useRef } from "react";

import { store } from "../../app/store";
import { useDispatch } from "react-redux";
import { addOutput, Guild, removeOutput, setOutput } from "./outputSlice";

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

      // "This Computer" is always available; Discord channels must still exist.
      const localSelected = lastOutputs.includes("local");
      const joinedGuilds = new Set<string>();
      const restoredChannels: string[] = [];
      for (const id of lastOutputs) {
        if (id === "local") {
          continue;
        }
        // Silently skip channels that are no longer available
        const guildId = channelsToGuild[id];
        if (!guildId || joinedGuilds.has(guildId)) {
          continue;
        }
        joinedGuilds.add(guildId);
        restoredChannels.push(id);
      }

      // Update the output selection to match the restored outputs.
      if (multipleOutputsEnabled) {
        // The selection starts as ["local"]. Drop "local" only when the user
        // had deselected it and we restored at least one channel; otherwise
        // fall back to "This Computer".
        if (restoredChannels.length > 0 && !localSelected) {
          dispatch(removeOutput("local"));
        }
        for (const id of restoredChannels) {
          dispatch(addOutput(id));
        }
      } else if (restoredChannels.length > 0) {
        // Single output mode: replace the default "This Computer" output
        dispatch(setOutput(restoredChannels[0]));
      }

      // Join the restored Discord channels
      for (const id of restoredChannels) {
        window.kenku.joinChannel(id);
      }

      // Local playback ("This Computer") is on by default. Mute it unless the
      // restored outputs keep it active, so audio doesn't play in both "This
      // Computer" and the restored output.
      const localActive =
        restoredChannels.length === 0 ||
        (multipleOutputsEnabled && localSelected);
      if (!localActive) {
        window.kenku.setLoopback(false);
      }
    });

    return () => {
      window.kenku.removeAllListeners("DISCORD_GUILDS");
    };
  }, [dispatch]);
}
