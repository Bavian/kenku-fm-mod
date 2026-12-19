import React, { useRef, useState } from "react";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import Typography from "@mui/material/Typography";

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  DragStartEvent,
  DragOverlay,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";

import { TrackItem } from "./TrackItem";
import { SortableItem } from "../../common/SortableItem";

import { useDispatch } from "react-redux";
import { Playlist, Track, moveTrack } from "./playlistsSlice";
import { moveQueueIfNeeded } from "./playlistPlaybackSlice";

import { useHideScrollbar } from "../../../renderer/common/useHideScrollbar";

type PlaylistTracksProps = {
  items: Track[];
  playlist: Playlist;
  onPlay: (id: string) => void;
  onScrollPastThreshold?: (past: boolean) => void;
  /**
   * When set, the list is in search mode: tracks are rendered as plain
   * (non-sortable) items and drag & drop is disabled, because reordering a
   * filtered subset would be ambiguous.
   */
  isSearching?: boolean;
  /** Clears the search query; shown in the empty-state when searching. */
  onClearSearch?: () => void;
  /**
   * Per-track highlight word indices (from `getHighlightRanges`), keyed by
   * track id. Only used while searching.
   */
  highlights?: Map<string, number[]>;
};

export function PlaylistTracks({
  items,
  playlist,
  onPlay,
  onScrollPastThreshold,
  isSearching = false,
  onClearSearch,
  highlights,
}: PlaylistTracksProps) {
  const dispatch = useDispatch();

  const pointerSensor = useSensor(PointerSensor, {
    activationConstraint: { distance: 10 },
  });
  const keyboardSensor = useSensor(KeyboardSensor, {
    coordinateGetter: sortableKeyboardCoordinates,
  });

  const sensors = useSensors(pointerSensor, keyboardSensor);

  const [dragId, setDragId] = useState<string | null>(null);
  function handleDragStart(event: DragStartEvent) {
    setDragId(event.active.id);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;

    if (active.id !== over.id) {
      dispatch(
        moveTrack({
          playlistId: playlist.id,
          active: active.id,
          over: over.id,
        }),
      );
      dispatch(
        moveQueueIfNeeded({
          playlistId: playlist.id,
          active: active.id,
          over: over.id,
        }),
      );
    }

    setDragId(null);
  }

  const scrollRef = useRef<HTMLDivElement>(null);
  const hideScrollbar = useHideScrollbar(scrollRef);

  const pastThresholdRef = useRef(false);
  function handleScroll() {
    if (!onScrollPastThreshold) {
      return;
    }
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    const past = container.scrollTop > 32;
    if (past !== pastThresholdRef.current) {
      pastThresholdRef.current = past;
      onScrollPastThreshold(past);
    }
  }

  return (
    <Box
      sx={{
        overflowY: "auto",
        maskImage:
          "linear-gradient(to bottom, transparent, black 60px, black calc(100% - 64px), transparent)",
        position: "absolute",
        width: "100%",
        height: "calc(100% - 60px)",
        pt: "60px",
        top: "60px",
        left: 0,
        px: 2,
      }}
      ref={scrollRef}
      onScroll={handleScroll}
      {...hideScrollbar}
    >
      <List
        sx={{
          width: "100%",
          minWidth: 360,
          maxWidth: 720,
          margin: "0 auto",
          marginBottom: "240px",
        }}
      >
        {isSearching ? (
          items.length === 0 ? (
            <Box sx={{ textAlign: "center", py: 8 }}>
              <Typography variant="body1" color="text.secondary">
                No tracks found
              </Typography>
              {onClearSearch ? (
                <Button
                  onClick={onClearSearch}
                  sx={{ mt: 2, color: "primary.main" }}
                >
                  Clear search
                </Button>
              ) : null}
            </Box>
          ) : (
            items.map((item) => (
              <TrackItem
                key={item.id}
                track={item}
                playlist={playlist}
                onPlay={onPlay}
                highlights={highlights?.get(item.id)}
              />
            ))
          )
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={items} strategy={verticalListSortingStrategy}>
              {items.map((item) => (
                <SortableItem key={item.id} id={item.id}>
                  <TrackItem track={item} playlist={playlist} onPlay={onPlay} />
                </SortableItem>
              ))}
              <DragOverlay>
                {dragId ? (
                  <TrackItem
                    track={items.find((track) => track.id === dragId)}
                    playlist={playlist}
                    onPlay={onPlay}
                  />
                ) : null}
              </DragOverlay>
            </SortableContext>
          </DndContext>
        )}
      </List>
    </Box>
  );
}
