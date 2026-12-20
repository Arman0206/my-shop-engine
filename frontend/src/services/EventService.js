import { coreApi } from "./apiClient";

// Fire-and-forget interaction logging for recommendations (impression / click / add_to_cart).
// Never throws: analytics must not break the shopping flow.
const EventService = {
  log: (events) =>
    coreApi.post("/events", { events: Array.isArray(events) ? events : [events] }).catch(() => {}),
};

export default EventService;
