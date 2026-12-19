import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate, useParams } from "react-router-dom";

import Add from "@mui/icons-material/AddCircleRounded";
import Back from "@mui/icons-material/ChevronLeftRounded";
import MoreVert from "@mui/icons-material/MoreVertRounded";
import Backdrop from "@mui/material/Backdrop";
import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import { RootState } from "../../app/store";
import { backgrounds, isBackground } from "../../backgrounds";
import { useFolderDrop } from "../../common/useFolderDrop";
import { addTracksToQueueIfNeeded, startQueue } from "./playlistPlaybackSlice";
import { PlaylistSettings } from "./PlaylistSettings";
import { addTracks, removePlaylist, Track } from "./playlistsSlice";
import { PlaylistSearch } from "./PlaylistSearch";
import { PlaylistTracks } from "./PlaylistTracks";
import { buildTrackIndex, getHighlightRanges, searchTracks } from "./trackSearch";
import { TrackAdd } from "./TrackAdd";

type PlaylistProps = {
  onPlay: (track: Track) => void;
};

export function Playlist({ onPlay }: PlaylistProps) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const playlists = useSelector((state: RootState) => state.playlists);
  const { playlistId } = useParams();
  const playlist = playlists.playlists.byId[playlistId];

  const [addOpen, setAddOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [query, setQuery] = useState("");
  // Start collapsed: the search bar opens only when the user asks for it
  // (icon tap, Ctrl/Cmd+F), not automatically when the playlist screen opens.
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapperRef = useRef<HTMLDivElement>(null);

  const handleSearchExpand = useCallback(() => {
    setSearchExpanded(true);
    // Focus after the input has mounted (Grow keeps it mounted while open)
    requestAnimationFrame(() => {
      const input = searchInputRef.current;
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });
  }, []);

  // The search icon toggles the bar: opens it when collapsed, closes it when
  // already expanded (the query is kept so the badge/tooltip still reflect it).
  const handleSearchToggle = useCallback(() => {
    if (searchExpanded) {
      setSearchExpanded(false);
    } else {
      handleSearchExpand();
    }
  }, [searchExpanded, handleSearchExpand]);

  const handleScrollPastThreshold = useCallback(
    (past: boolean) => {
      // Only collapse when scrolling past the threshold, and never while the
      // input is focused. Scrolling back up does not re-expand (hysteresis).
      if (past && !searchFocused) {
        setSearchExpanded(false);
      }
    },
    [searchFocused],
  );

  // Collapse when clicking or tapping outside the search bar
  useEffect(() => {
    if (!searchExpanded) {
      return;
    }
    function handlePointerDown(event: PointerEvent) {
      const wrapper = searchWrapperRef.current;
      if (wrapper && !wrapper.contains(event.target as Node)) {
        setSearchExpanded(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [searchExpanded]);

  // The input unmounts when the bar collapses; make sure focus state resets
  useEffect(() => {
    if (!searchExpanded) {
      setSearchFocused(false);
    }
  }, [searchExpanded]);

  // Keyboard shortcuts: Ctrl/Cmd+F opens search, Esc clears the query first
  // and collapses on the next press
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        handleSearchExpand();
      } else if (event.key === "Escape") {
        if (query !== "") {
          setQuery("");
        } else {
          setSearchExpanded(false);
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [query, handleSearchExpand]);

  const allItems = useMemo(
    () => playlist.tracks.map((id) => playlists.tracks[id]),
    [playlist.tracks, playlists.tracks],
  );

  // Rebuild the (expensive) search index only when the playlist's tracks
  // change; filtering below is then a cheap memoized pass per query.
  const trackIndex = useMemo(() => buildTrackIndex(allItems), [allItems]);

  const isSearching = query.trim() !== "";

  const items = useMemo(() => {
    if (!isSearching) {
      return allItems;
    }
    // Map matched ids back to full Track objects so playback and track
    // settings keep working from filtered results.
    return searchTracks(trackIndex, query)
      .map((match) => playlists.tracks[match.id])
      .filter((track) => track !== undefined);
  }, [isSearching, trackIndex, query, playlists.tracks]);

  // Word indices to highlight per track; empty map when not searching.
  const highlightRanges = useMemo(
    () => getHighlightRanges(trackIndex, query),
    [trackIndex, query],
  );

  const image = isBackground(playlist.background)
    ? backgrounds[playlist.background]
    : playlist.background;

  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const menuOpen = Boolean(anchorEl);
  function handleMenuClick(event: React.MouseEvent<HTMLButtonElement>) {
    setAnchorEl(event.currentTarget);
  }
  function handleMenuClose() {
    setAnchorEl(null);
  }

  function handleEdit() {
    setSettingsOpen(true);
    handleMenuClose();
  }

  function handleCopyID() {
    navigator.clipboard.writeText(playlist.id);
    handleMenuClose();
  }

  function handleDelete() {
    dispatch(removePlaylist(playlist.id));
    navigate(-1);
    handleMenuClose();
  }

  function handleTrackPlay(trackId: string) {
    const track = playlists.tracks[trackId];
    if (track) {
      let tracks = [...playlist.tracks];
      dispatch(startQueue({ tracks, trackId, playlistId: playlist.id }));
      onPlay(track);
    }
  }

  const { dragging, containerListeners, overlayListeners } = useFolderDrop(
    (directories) => {
      const tracks: Track[] = [];
      for (let directory of Object.values(directories)) {
        tracks.push(...directory.audioFiles);
      }
      dispatch(addTracks({ tracks, playlistId: playlist.id }));
      dispatch(
        addTracksToQueueIfNeeded({
          playlistId: playlist.id,
          trackIds: tracks.map((track) => track.id),
        }),
      );
    },
  );

  return (
    <>
      <Container
        sx={{
          padding: "0px !important",
          display: "flex",
          flexDirection: "column",
          height: "100vh",
        }}
        {...containerListeners}
      >
        <Box
          sx={{
            backgroundImage: `url("${image}")`,
            backgroundSize: "cover",
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            pointerEvents: "none",
          }}
        />
        <Box
          sx={{
            backgroundImage:
              "linear-gradient(0deg, #ffffff44 30%,  #00000088 100%)",
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            pointerEvents: "none",
          }}
        />
        <Stack
          p={4}
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          sx={{ zIndex: 1 }}
        >
          <IconButton onClick={() => navigate(-1)} sx={{ mr: "40px" }}>
            <Back />
          </IconButton>
          <Typography sx={{ zIndex: 1 }} variant="h3" noWrap>
            {playlist.title}
          </Typography>
          <Stack direction="row" alignItems="center">
            <PlaylistSearch
              query={query}
              onQueryChange={setQuery}
              expanded={searchExpanded}
              onToggle={handleSearchToggle}
              onFocusChange={setSearchFocused}
              inputRef={searchInputRef}
              wrapperRef={searchWrapperRef}
              resultCount={isSearching ? items.length : undefined}
            />
            <Tooltip title="Add Track">
              <IconButton onClick={() => setAddOpen(true)}>
                <Add />
              </IconButton>
            </Tooltip>
            <IconButton onClick={handleMenuClick}>
              <MoreVert />
            </IconButton>
          </Stack>
        </Stack>
        <PlaylistTracks
          items={items}
          playlist={playlist}
          onPlay={handleTrackPlay}
          onScrollPastThreshold={handleScrollPastThreshold}
          isSearching={isSearching}
          onClearSearch={() => setQuery("")}
          highlights={highlightRanges}
        />
        <Backdrop
          open={dragging}
          sx={{ zIndex: 100, bgcolor: "rgba(0, 0, 0, 0.8)" }}
          {...overlayListeners}
        >
          <Typography sx={{ pointerEvents: "none" }}>
            Drop the tracks here...
          </Typography>
        </Backdrop>
      </Container>
      <Menu
        id="playlist-menu"
        anchorEl={anchorEl}
        open={menuOpen}
        onClose={handleMenuClose}
        MenuListProps={{
          "aria-labelledby": "more-button",
        }}
      >
        <MenuItem onClick={handleEdit}>Edit</MenuItem>
        <MenuItem onClick={handleCopyID}>Copy ID</MenuItem>
        <MenuItem onClick={handleDelete}>Delete</MenuItem>
      </Menu>
      <TrackAdd
        playlistId={playlist.id}
        open={addOpen}
        onClose={() => setAddOpen(false)}
      />
      <PlaylistSettings
        playlist={playlist}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}
