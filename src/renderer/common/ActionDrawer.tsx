import React, { useRef, useState } from "react";
import Box from "@mui/material/Box";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import SettingsIcon from "@mui/icons-material/SettingsRounded";
import { Toolbar, Stack, Typography, Link, CircularProgress } from "@mui/material";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import { OutputListItems } from "../features/output/OutputListItems";
import { InputListItems } from "../features/input/InputListItems";
import { BookmarkListItems } from "../features/bookmarks/BookmarkListItems";
import { Settings } from "../features/settings/Settings";
import { setStatus } from "../features/connection/connectionSlice";

import { RootState } from "../app/store";
import { useSelector, useDispatch } from "react-redux";

import icon from "../../assets/icon.svg";
import { useHideScrollbar } from "./useHideScrollbar";
import { showWindowControls } from "./showWindowControls";

export const drawerWidth = 240;

export function ActionDrawer() {
  const settings = useSelector((state: RootState) => state.settings);
  const connection = useSelector((state: RootState) => state.connection);
  const dispatch = useDispatch();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const hideScrollbar = useHideScrollbar(scrollRef);

  function handleRetry() {
    if (connection.status === "disconnected" && settings.discordToken) {
      dispatch(setStatus("connecting"));
      window.kenku.connect(settings.discordToken);
    }
  }

  return (
    <Box component="nav" sx={{ width: drawerWidth, flexShrink: 0 }}>
      <Drawer
        variant="permanent"
        sx={{
          "& .MuiDrawer-paper": {
            boxSizing: "border-box",
            width: drawerWidth,
            border: "none",
            bgcolor: "background.default",
            overflowY: "initial",
          },
        }}
        open
      >
        <Toolbar
          sx={{
            justifyContent: showWindowControls ? "space-between" : "end",
            bgcolor: "background.paper",
            px: 1,
            WebkitAppRegion: "drag",
            minHeight: "52px",
          }}
          disableGutters
          variant="dense"
          onDoubleClick={(e) =>
            e.target === e.currentTarget && window.kenku.toggleMaximize()
          }
        >
          {showWindowControls && (
            <Box sx={{ width: "36px", height: "36px", m: 1 }}>
              <img src={icon} />
            </Box>
          )}
          <IconButton
            onClick={() => setSettingsOpen(true)}
            sx={{ WebkitAppRegion: "no-drag" }}
          >
            <SettingsIcon />
          </IconButton>
          <Settings
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
          />
        </Toolbar>
        <Box sx={{ overflowY: "auto" }} ref={scrollRef} {...hideScrollbar}>
          <Stack>
            <BookmarkListItems />
            {settings.externalInputsEnabled && <InputListItems />}
            <OutputListItems />
            {/* mx: 1 matches the theme's global ListItemButton margin (4px 8px, see
                app/theme.ts) so this row lines up with the Outputs header above, whose
                chevron sits 8px margin + 16px padding = 24px from the drawer edge. */}
            {(connection.status === "disconnected" ||
              connection.status === "connecting") && (
              <Stack direction="row" alignItems="center" sx={{ px: 2, mx: 1, marginY: 1 }}>
                <Typography variant="caption" sx={{ flex: 1 }}>
                  Connect{" "}
                  <Link
                    component="button"
                    variant="caption"
                    onClick={() => setSettingsOpen(true)}
                  >
                    Discord
                  </Link>{" "}
                  for more outputs
                </Typography>
                {/* Fixed-size slot keeps the spinner and retry icon in the exact same spot.
                    The retry control is a bare 24px icon (same size as the expand arrow
                    above); with the row's mx: 1 its right edge lands exactly on the arrow's. */}
                <Box
                  sx={{
                    width: "24px",
                    height: "24px",
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {connection.status === "connecting" ? (
                    <CircularProgress size={16} />
                  ) : settings.discordToken ? (
                    <Box
                      component="button"
                      onClick={handleRetry}
                      title="Retry connection"
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        p: 0,
                        border: "none",
                        borderRadius: "50%",
                        background: "transparent",
                        color: "action.active",
                        cursor: "pointer",
                        "&:hover": { backgroundColor: "action.hover" },
                      }}
                    >
                      <RefreshRounded sx={{ fontSize: "1.5rem" }} />
                    </Box>
                  ) : null}
                </Box>
              </Stack>
            )}
          </Stack>
        </Box>
      </Drawer>
    </Box>
  );
}
