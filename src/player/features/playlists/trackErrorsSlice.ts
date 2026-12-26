import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface TrackError {
  message: string;
  /** Timestamp of the failure (Date.now()) */
  at: number;
}

export interface TrackErrorsState {
  byTrackId: Record<string, TrackError>;
}

const initialState: TrackErrorsState = {
  byTrackId: {},
};

export const trackErrorsSlice = createSlice({
  name: "trackErrors",
  initialState,
  reducers: {
    markTrackError: (
      state,
      action: PayloadAction<{ trackId: string; message: string }>,
    ) => {
      state.byTrackId[action.payload.trackId] = {
        message: action.payload.message,
        at: Date.now(),
      };
    },
    clearTrackError: (state, action: PayloadAction<{ trackId: string }>) => {
      delete state.byTrackId[action.payload.trackId];
    },
  },
});

export const { markTrackError, clearTrackError } = trackErrorsSlice.actions;

export default trackErrorsSlice.reducer;