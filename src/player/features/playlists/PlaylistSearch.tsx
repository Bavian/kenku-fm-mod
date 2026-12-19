import React from "react";

import Clear from "@mui/icons-material/CloseRounded";
import Search from "@mui/icons-material/SearchRounded";
import Box from "@mui/material/Box";
import Grow from "@mui/material/Grow";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";

type PlaylistSearchProps = {
  query: string;
  onQueryChange: (query: string) => void;
  expanded: boolean;
  /** Toggles the search bar open/closed; wired to the search icon button. */
  onToggle: () => void;
  onFocusChange: (focused: boolean) => void;
  inputRef: React.RefObject<HTMLInputElement>;
  wrapperRef: React.RefObject<HTMLDivElement>;
  /**
   * Number of matching tracks while a query is active. Shown in the icon's
   * tooltip when the bar is collapsed, as a reminder of the search state.
   */
  resultCount?: number;
};

export function PlaylistSearch({
  query,
  onQueryChange,
  expanded,
  onToggle,
  onFocusChange,
  inputRef,
  wrapperRef,
  resultCount,
}: PlaylistSearchProps) {
  const searchActive = query !== "";
  const tooltipTitle =
    searchActive && !expanded && resultCount !== undefined
      ? `Search active: ${resultCount} ${resultCount === 1 ? "result" : "results"}`
      : "Search tracks";

  return (
    <Box ref={wrapperRef} sx={{ position: "relative" }}>
      <Tooltip title={tooltipTitle}>
        <IconButton onClick={onToggle} sx={{ position: "relative" }}>
          <Search />
          {searchActive && (
            <Box
              sx={{
                position: "absolute",
                top: 8,
                right: 8,
                width: 8,
                height: 8,
                borderRadius: "50%",
                bgcolor: "primary.main",
                pointerEvents: "none",
              }}
            />
          )}
        </IconButton>
      </Tooltip>
      <Grow
        in={expanded}
        timeout={180}
        unmountOnExit
        style={{ transformOrigin: "top right" }}
      >
        <Paper
          elevation={8}
          sx={{
            position: "absolute",
            top: "100%",
            right: 0,
            mt: 1,
            p: 1,
            width: 420,
            maxWidth: "80vw",
            zIndex: 10,
          }}
        >
          <TextField
            fullWidth
            size="small"
            autoFocus
            placeholder="Search tracks..."
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onFocus={() => onFocusChange(true)}
            onBlur={() => onFocusChange(false)}
            inputRef={inputRef}
            InputProps={{
              endAdornment: searchActive ? (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      aria-label="Clear search"
                      // Keep focus in the input when clicking the clear button
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => onQueryChange("")}
                    >
                      <Clear fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : null,
            }}
          />
        </Paper>
      </Grow>
    </Box>
  );
}
