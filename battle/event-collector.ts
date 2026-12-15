export interface EventCollectorCore<TInput, TEvent> {
  tickId?: string;
  emit: (input: TInput) => TEvent;
  events: TEvent[];
  round?: number;
}

export interface EventCollectorHooks<TInput, TEvent> {
  /** Runs on each new event before it is recorded. */
  decorate?: (event: TEvent) => void;
  /** Runs after the event is recorded; `emit` is bound to the collector the event was emitted through. */
  afterEmit?: (event: TEvent, emit: (input: TInput) => TEvent) => void;
}

/**
 * Collects the events of one resolution phase. Event ids are `r{round}{phase}-e{n}`, numbered in emit order;
 * a `tickId` set on the collector is copied onto each event.
 */
export function createEventCollector<TInput extends object, TEvent>(
  round: number,
  phase: string,
  hooks: EventCollectorHooks<TInput, TEvent> = {},
): EventCollectorCore<TInput, TEvent> {
  const events: TEvent[] = [];
  let eventNumber = 0;

  return {
    events,
    round,
    emit(input) {
      const event = {
        ...input,
        ...(this.tickId && { tickId: this.tickId }),
        eventId: `r${round}${phase}-e${++eventNumber}`,
        round,
      } as unknown as TEvent;
      hooks.decorate?.(event);
      events.push(event);
      hooks.afterEmit?.(event, this.emit.bind(this));
      return event;
    },
  };
}
