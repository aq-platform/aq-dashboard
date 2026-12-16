import {connectManualTerminal} from '../../api/manualTerminalClient';
import { attemptTerminalPath, connectNativeTerminal, liveAttempt } from '../../api/nativeTerminalClient';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../app/session';
import { queryKey } from '../../api/queryKeys';
import { connectInteractiveTerminal, type TerminalBinding, type TerminalConnection, type TerminalGrid, type TerminalState } from '../../api/interactiveTerminalClient';
import { readPreferences } from '../../app/preferences';
import { terminalOptions, matchTmuxCharacterWidths, guardUntrustedOutput, guardObservedTerminalQueries, guardObservedMouse, isObservedFocusReport, isObservedMouseReport, withControlModifier, clampTerminalFontSize, TERMINAL_FONT_SIZE_MAX, TERMINAL_FONT_SIZE_MIN, TERMINAL_FONT_SIZE_STEP, TERMINAL_LINE_HEIGHT } from './terminal/terminalSetup';
import { canFocusTerminal } from './terminal/terminalFocus';
import { attachTouchScroll } from './terminal/terminalTouchScroll';
import { snapshotLines } from './terminal/terminalSnapshot';
import { terminalSink } from './terminal/terminalSink';
import { ActionButton } from '../../components/layout/Workspace';
import { useMediaQuery } from '../../components/useMediaQuery';
import { formatAge } from '../../components/time/relative';
import type { OutputFeed } from './TerminalTail';
import styles from './InteractiveTerminal.module.css';

import { createTerminalLayout, MIN_PANE_COLUMNS, SCROLLBAR_PX, terminalCellWidth } from './terminal/terminalLayout';
export { MIN_PANE_COLUMNS, terminalCellWidth, columnsForPane } from './terminal/terminalLayout';

/** Phone key bar keys, in the spec's order: Esc, Tab, Ctrl (separate), arrows, Enter. */
const KEYS = [['Esc', 'Esc', '\x1b'], ['Tab', 'Tab', '\t'], ['←', 'Left arrow', '\x1b[D'], ['↑', 'Up arrow', '\x1b[A'], ['↓', 'Down arrow', '\x1b[B'], ['→', 'Right arrow', '\x1b[C'], ['Enter', 'Enter', '\r']] as const;

/** Port of agent-queue2 InteractiveTerminal/TerminalPane; the renderer and gestures
 * are unchanged in principle, while authority comes exclusively from v2 receipts. */
export interface TerminalPaneProps {
  terminalId: string; name: string;
  /** Republishes this pane's active Watch output for the Transcript drawer (no second watch). */
  feed?: OutputFeed;
  /** The Transcript drawer (AG-C) is open; the phone Terminal | Transcript switch opens it and reflects it. */
  transcriptOpen?: boolean;
  onTranscript?: (opener: HTMLElement) => void;
  /** Opens Session details from the phone More menu. */
  onDetails?: (opener: HTMLElement) => void;
  /** Why the Message slot is unavailable (AG-C), or null when Message is offered; shown in the phone action bar's description. */
  messageReason?: string | null;
  /** Opens the Message drawer from the phone action bar. */
  onMessage?: (opener: HTMLElement) => void;
  /** Session facts appended to the one-row status footer. */
  facts?: ReactNode;
  /** Names the region when several panes share a page (split view). */
  label?: string;
  /** Persistent manual session transport. */
  manual?: boolean;
  /** Persistent supervisor pane; input authority is granted by its connect response. */
  supervisorId?: string;
  /** Service-user host shell, separate from an agent. */
  hostShell?: boolean;
  /** A queued attempt's live tmux attach, resolved by `InteractiveTerminal`: it takes the host shell's path. */
  attemptId?: string;
  /** Receives the repaint action while one is offered (null otherwise); the caller then shows
   * the control in its own header instead of the footer. Pass a stable callback. */
  onRepaint?: (repaint: (() => void) | null) => void;
  /** Freeze input after lifecycle completion without remounting the observed screen. */
  inputEnabled?: boolean;
  /** Older workers with no input signal and a one-shot prompt. */
  watchByDefault?: boolean;
  progress?: string;
  compact?: boolean;
}
export function InteractiveTerminal(props: TerminalPaneProps) {
  const { queryContext: c } = useSession();
  // A running attempt's terminal is a live tmux attach, like a worker's host shell; only an attempt
  // with finite input (or none found) keeps the observed-output path.
  const native = !props.manual && !props.hostShell && !props.supervisorId;
  const live = useQuery({
    queryKey: queryKey(c, 'terminal-live-attempt', { terminalId: props.terminalId }),
    queryFn: ({ signal }) => liveAttempt(props.terminalId, signal),
    enabled: native && props.inputEnabled !== false, retry: false, staleTime: Infinity,
  });
  if (live.isLoading) return null;
  const attemptId = native && live.data && !live.data.finiteInput ? live.data.id : undefined;
  return <TerminalPane key={`${props.terminalId}:${c.principalId}:${c.authorizationRevision}:${c.contractVersion}:${attemptId ?? ''}`} {...props} attemptId={attemptId} watchByDefault={native && props.watchByDefault && !live.data?.finiteInput} />;
}
/** The pane reports `data-cols` (rendered) and `data-fit-cols` (what its width fits, before the 80-column floor). */
function TerminalPane({ terminalId, name, feed, transcriptOpen = false, onTranscript, onDetails, messageReason = 'Session messages are not offered here', onMessage, facts, label = 'Interactive agent terminal', manual = false, hostShell = false, supervisorId, attemptId, onRepaint, inputEnabled = true, watchByDefault = false, progress, compact = false }: TerminalPaneProps) {
  const { bootstrap, queryContext } = useSession();
  const queryClient = useQueryClient();
  const controlCapability = bootstrap.capability('terminal.control'), allowControl = !!supervisorId || manual || hostShell || ((!!attemptId || !watchByDefault) && controlCapability.enabled);
  // An observed output stream keeps its session's grid; a controller may ask the session to follow its pane.
  const observed = !!supervisorId || (!manual && !hostShell && !attemptId);
  // A running attempt's live attach is drawn by the worker's read-only, `ignore-size` tmux client on a PTY
  // of the agent pane's size, so its bytes are only valid on the grid its `ready` frame names. The viewer
  // keeps that grid (panning when the pane is narrower) and never asks to resize the agent's pane.
  const serverGrid = !!attemptId;
  const fixed = observed || serverGrid;
  const phone = useMediaQuery('(max-width: 767px)');
  const ids = useId(), helpId = `${ids}-help`, menuId = `${ids}-more`, messageNoteId = `${ids}-message-note`;
  const actions = useRef<HTMLDivElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), pane = useRef<HTMLElement>(null), typeButton = useRef<HTMLButtonElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const inputAllowed = useRef(inputEnabled); inputAllowed.current = inputEnabled;
  const uncertain = useRef(false);
  const connection = useRef<TerminalConnection | null>(null);
  const [state, setState] = useState<TerminalState>({ message: 'Connecting…', connected: false, controlling: false, canControl: false, paused: false });
  const headless = attemptId && state.connected ? !state.canControl : watchByDefault;
  const [attempt, setAttempt] = useState(0), [watching, setWatching] = useState(true);
  // U11: the screen at the moment observation stopped, and the identity/epoch a reconnect must match.
  const [snapshot, setSnapshot] = useState<string[] | null>(null);
  const binding = useRef<TerminalBinding | null>(null);
  // Sticky on-screen Ctrl: the ref is read by xterm's onData, the state renders aria-pressed.
  const [ctrl, setCtrlState] = useState(false), ctrlArmed = useRef(false);
  const setCtrl = useCallback((on: boolean) => { ctrlArmed.current = on; setCtrlState(on); }, []);
  const [fontSize, setFontSize] = useState(() => clampTerminalFontSize(readPreferences().terminalFontSize)), fontSizeRef = useRef(fontSize);
  const relayout = useRef<() => void>(() => {});
  const serverSized = useRef(false);
  const grid = useRef<TerminalGrid | undefined>(undefined);
  // A managed terminal is fitted to its pane only while this viewer is its controller; `requested` is the last size the session was asked for or reported.
  const controllingRef = useRef(false), requested = useRef<TerminalGrid | undefined>(undefined);
  const [panColumns, setPanColumns] = useState<number | null>(null);
  const keys = useRef<HTMLDivElement>(null);
  const [keyFade, setKeyFade] = useState({ start: false, end: false });
  useEffect(() => {
    if (!host.current || !watching || (watchByDefault && !inputEnabled)) return;
    const term = new Terminal({ ...terminalOptions(fontSizeRef.current), cols: 80, rows: 24, altClickMovesCursor: !fixed });
    terminal.current = term; grid.current = undefined; serverSized.current = false;
    const fit = new FitAddon(); term.loadAddon(fit); matchTmuxCharacterWidths(term); term.open(host.current);
    // Below 80 columns the frame scrolls instead of the font shrinking; size the floor in terminal cells, not page `ch`.
    if (term.element) term.element.style.minInlineSize = `${Math.ceil(MIN_PANE_COLUMNS * terminalCellWidth(fontSizeRef.current)) + SCROLLBAR_PX}px`;
    const guarded = [...guardUntrustedOutput(term), ...(fixed ? [...guardObservedTerminalQueries(term), guardObservedMouse(term)] : [])];
    term.textarea?.setAttribute('aria-label', `${name} terminal input`);
    term.textarea?.setAttribute('aria-describedby', helpId);
    term.attachCustomKeyEventHandler(event => {
      if (fixed && event.key === 'Escape' && !event.isComposing && inputAllowed.current && !term.options.disableStdin) {
        if (event.type === 'keydown' && !event.repeat) connection.current?.sendEscape();
        return false;
      }
      if (event.type === 'keydown' && event.ctrlKey && event.key.toLowerCase() === 'm') { (typeButton.current??pane.current)?.focus(); return false; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && term.hasSelection()) return false;
      return true;
    });
    function connectTransport(options: Parameters<typeof connectInteractiveTerminal>[0]): TerminalConnection {
      if (supervisorId) return connectManualTerminal(options, `/api/supervisors/${encodeURIComponent(supervisorId)}/terminal`, 'supervisor');
      if (hostShell) return connectManualTerminal(options, `/api/worker-terminals/shells/${terminalId}/terminal`);
      if (attemptId) return connectManualTerminal({ ...options, watchByDefault }, attemptTerminalPath(attemptId), 'attempt');
      if (manual) return connectManualTerminal(options);
      if (inputEnabled) return connectNativeTerminal(options);
      return connectInteractiveTerminal(options);
    }
    const job = crypto.randomUUID();
    const sink = terminalSink(term);
    const freeze = () => { const lines = snapshotLines(term.buffer.active, term.rows); if (lines.length) setSnapshot(lines); };
    const transport: TerminalConnection = connectTransport({ terminalId, allowControl, initiallyPaused: uncertain.current, expect: binding.current,
      read: (part, fetcher) => queryClient.fetchQuery({ queryKey: queryKey(queryContext, 'terminal-tail', { terminalId, part, watchJob: job }), queryFn: fetcher, retry: false, staleTime: 0, gcTime: 0 }),
      write: bytes => { feed?.append(bytes); return sink.write(bytes); },
      reset: () => { freeze(); feed?.restart(); return sink.reset(); },
      state: next => {
        uncertain.current ||= next.inputDeliveryUncertain === true;
        if (next.binding) binding.current = next.binding;
        if (next.grid) serverSized.current = next.serverSized === true || manual || hostShell || !!attemptId || !!supervisorId;
        if (next.grid && (next.grid.columns !== grid.current?.columns || next.grid.rows !== grid.current.rows)) {
          grid.current = next.grid; requested.current = next.grid;
          term.resize(next.grid.columns, next.grid.rows);
          updateWidth();
          relayout.current();
        }
        if (!next.connected) freeze();
        // Fitting the pane is the controller's request to resize the session; a server grid is never fitted.
        controllingRef.current = next.controlling && !serverGrid;
        if (!controllingRef.current) requested.current = grid.current;
        term.options.disableStdin = !next.controlling;
        if (attemptId || watchByDefault) term.textarea?.setAttribute('aria-label', `${name} terminal ${next.canControl ? 'input' : 'output'}`);
        feed?.status(next.message, next.connected); setState(next);
      },
    }); connection.current = transport;
    function updateWidth() {
      if (!term.element) return;
      const columns = serverSized.current || (fixed && !controllingRef.current) ? term.cols : MIN_PANE_COLUMNS;
      term.element.style.minInlineSize = `${Math.ceil(columns * terminalCellWidth(fontSizeRef.current)) + SCROLLBAR_PX}px`;
    }
    const data = term.onData(value => {
      if (isObservedFocusReport(value) || (fixed && isObservedMouseReport(value))) return;
      const modified = ctrlArmed.current && value !== '\x1b';
      if (modified) { value = withControlModifier(value); setCtrl(false); }
      if ((attemptId && term.options.disableStdin) || !inputAllowed.current) return;
      if (modified && value === '\x1b' && fixed) transport.sendEscape();
      else transport.sendInput(new TextEncoder().encode(value));
    });
    const binary = fixed ? null : term.onBinary(value => inputAllowed.current && transport.sendInput(Uint8Array.from(value, c => c.charCodeAt(0) & 255)));
    const resize = fixed ? null : term.onResize(size => { if (!serverSized.current) transport.resize?.(size.cols, size.rows); });
    const layout = createTerminalLayout({
      term, fit, host, frame, pane, fixed, serverSized, controlling: controllingRef, requested,
      transport, updateWidth, setPanColumns,
    });
    relayout.current = layout.schedule;
    layout.observe();
    const wheelTarget = host.current;
    const wheel = (event: WheelEvent) => {
      // xterm emits cursor-key input for wheel movement in alternate screens.
      // Capture the gesture before xterm and keep it in the viewer.
      event.stopImmediatePropagation();
      if (event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.ctrlKey) return;
      event.preventDefault();
      const viewport = frame.current;
      if (!viewport) return;
      const rowHeight = fontSizeRef.current * TERMINAL_LINE_HEIGHT;
      const distance = event.deltaY * (event.deltaMode === 1 ? rowHeight : event.deltaMode === 2 ? viewport.clientHeight : 1);
      if (viewport.scrollHeight > viewport.clientHeight) viewport.scrollTop += distance;
      else term.scrollLines(Math.sign(distance) * Math.ceil(Math.abs(distance) / rowHeight));
    };
    const wheelHandler = fixed ? wheel : null;
    if (wheelHandler) wheelTarget.addEventListener('wheel', wheelHandler, { capture: true, passive: false });
    const touch = attachTouchScroll(host.current, { lineHeight: () => fontSizeRef.current * TERMINAL_LINE_HEIGHT, scroll: lines => {
      const viewport = frame.current;
      if (fixed && viewport && viewport.scrollHeight > viewport.clientHeight) viewport.scrollTop += lines * fontSizeRef.current * TERMINAL_LINE_HEIGHT;
      else term.scrollLines(lines);
    }, onTap: () => { if ((!attemptId || !term.options.disableStdin) && canFocusTerminal()) term.focus(); } });
    return () => {
      relayout.current = () => {}; setPanColumns(null);
      freeze(); transport.close(); connection.current = null; feed?.end(); layout.dispose(); touch();
      if (wheelHandler) wheelTarget.removeEventListener('wheel', wheelHandler, true);
      data.dispose(); binary?.dispose(); resize?.dispose(); guarded.forEach(g => g.dispose()); term.dispose(); terminal.current = null;
    };
  }, [terminalId, name, manual, hostShell, supervisorId, attemptId, watchByDefault, fixed, serverGrid, allowControl, queryClient, queryContext.principalId, queryContext.authorizationRevision, queryContext.contractVersion, attempt, watching, feed, setCtrl, helpId]);
  // Ending a process fences input and stops reconnect/lease work without disposing its screen.
  useEffect(() => {
    if (inputEnabled) return;
    const term = terminal.current;
    if (term) setSnapshot(snapshotLines(term.buffer.active, term.rows));
    connection.current?.close();
    connection.current = null;
    setState({ message: 'Ended', connected: false, controlling: false, canControl: false, paused: false });
  }, [inputEnabled]);
  useEffect(() => {
    if (state.controlling && terminal.current) {
      if (fixed || serverSized.current) relayout.current(); else connection.current?.resize?.(terminal.current.cols, terminal.current.rows);
    }
    if (!state.controlling) setCtrl(false);
  }, [fixed, state.controlling, setCtrl]);
  useEffect(() => {
    if (fontSizeRef.current === fontSize) return;
    fontSizeRef.current = fontSize;
    if (terminal.current) {
      terminal.current.options.fontSize = fontSize;
      if (terminal.current.element) terminal.current.element.style.minInlineSize = `${Math.ceil((fixed ? terminal.current.cols : MIN_PANE_COLUMNS) * terminalCellWidth(fontSize)) + SCROLLBAR_PX}px`;
      relayout.current();
    }
  }, [fixed, fontSize]);
  useEffect(() => {
    if (!onRepaint) return;
    onRepaint(state.canRepaint ? () => connection.current?.repaint?.() : null);
    return () => onRepaint(null);
  }, [onRepaint, state.canRepaint]);
  // Keys become active after the interactive connection is acknowledged.
  const keyBar = phone && state.controlling;
  const updateKeyFade = useCallback(() => {
    const bar = keys.current; if (!bar) return;
    const start = bar.scrollLeft > 1, end = bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1;
    setKeyFade(previous => previous.start === start && previous.end === end ? previous : { start, end });
  }, []);
  useEffect(() => {
    const bar = keys.current; if (!bar || !keyBar) return;
    const observer = new ResizeObserver(updateKeyFade); observer.observe(bar); updateKeyFade();
    return () => observer.disconnect();
  }, [updateKeyFade, keyBar]);
  const now = useServerNow(state);
  useEffect(() => {
    if (!moreOpen) return;
    const close = (event: PointerEvent) => { if (!(event.target instanceof Node) || !actions.current?.contains(event.target)) setMoreOpen(false); };
    document.addEventListener('pointerdown', close); return () => document.removeEventListener('pointerdown', close);
  }, [moreOpen]);
  function focusTerminal() { if (canFocusTerminal()) terminal.current?.focus(); }
  function send(value: string) {
    if (ctrlArmed.current) { value = withControlModifier(value); setCtrl(false); }
    if (inputAllowed.current) {
      if (fixed && value === '\x1b') connection.current?.sendEscape();
      else connection.current?.sendInput(new TextEncoder().encode(value));
    }
    focusTerminal();
  }
  const controlBlocked = !state.controlling && (!state.canControl || state.paused);
  // Why typing is temporarily unavailable (N-07), from what this pane knows: capability, delivery pause, connection, policy.
  const controlReason = headless || !controlBlocked ? null
    : !allowControl ? controlCapability.enabled ? 'Terminal control is not offered by this AQ server' : controlCapability.reason
    : state.paused ? !observed ? null : 'Input delivery is uncertain, so typing is paused. Reconnect to check this terminal again.'
    : !state.connected ? 'Connecting to the terminal for input.'
    : 'This terminal does not accept input: its AQ terminal policy has input turned off.';
  const controlReasonId = `${ids}-control-reason`;
  const reconnect = () => { if (!inputAllowed.current) return; if(manual) uncertain.current=false; setWatching(true); setAttempt(n => n + 1); };
  const disconnect = () => { void connection.current?.release(); setWatching(false); setState({ message: 'Disconnected', controlling: false, connected: false, canControl: false, paused: state.paused }); };
  const phase = state.connected ? 'connected' : watching && state.message === 'Connecting…' ? 'connecting' : 'disconnected';
  const lease = state.lease && now !== null ? state.lease : null;
  const frozen = phase === 'disconnected' && snapshot !== null;
  const leaseText = lease && `Controlled by ${lease.mine ? `${bootstrap.principal.displayName} (you)` : 'another viewer'} · lease expires in ${countdown(lease.expiresAtMs - now!)}`;
  // The lease line restates the default mode message, so keep that message for assistive technology only.
  const routineMessage = state.message === 'You have control' || state.message === 'Waiting for interactive connection';
  const endedViewer = headless && !inputEnabled;
  const status = headless && state.connected && state.message === 'Waiting for interactive connection'
    ? 'Connected · Output only' : state.message;
  const viewSwitch = onTranscript && <OutputViewSwitch transcript={transcriptOpen} onTranscript={onTranscript} />;

  const moreButton = () => actions.current?.querySelector<HTMLButtonElement>('[aria-label="More terminal actions"]') ?? undefined;
  const closeMore = () => { setMoreOpen(false); moreButton()?.focus(); };
  const panHint = panColumns !== null && <span className={styles.pan}>{panColumns} columns · pan to view <span aria-hidden="true">→</span></span>;
  return <section ref={pane} className={styles.pane} tabIndex={-1} aria-label={label} data-interactive-terminal data-compact={compact || undefined} data-controlling={state.controlling || undefined}>
    {(!compact || phone || (inputEnabled && (phase === 'disconnected' || state.paused))) && <div className={styles.toolbar}>
      {state.notice && <p role="status" className={styles.notice}>{state.notice}</p>}
      <div className={styles.controls} data-lease={leaseText ? true : undefined} data-disconnected={phase === 'disconnected' || undefined}>
        <span className={styles.state}>
          <span role="status" className={leaseText && routineMessage ? 'visually-hidden' : undefined}>{status}</span>
          {leaseText && <span className={styles.lease}>{leaseText}</span>}
        </span>
        {/* Phone text size (desktop keeps browser zoom) shares the mode row so the terminal keeps its height. */}
        <div className={styles.textSize} role="group" aria-label="Text size">
          <button type="button" aria-label="A− Decrease text size" disabled={fontSize <= TERMINAL_FONT_SIZE_MIN} onClick={() => setFontSize(size => clampTerminalFontSize(size - TERMINAL_FONT_SIZE_STEP))}>A−</button>
          <span className={styles.size}>{fontSize}px</span>
          <button type="button" aria-label="A+ Increase text size" disabled={fontSize >= TERMINAL_FONT_SIZE_MAX} onClick={() => setFontSize(size => clampTerminalFontSize(size + TERMINAL_FONT_SIZE_STEP))}>A+</button>
        </div>
        {!phone && !endedViewer && (phase === 'disconnected'||state.paused) && <ActionButton onClick={reconnect}>Reconnect</ActionButton>}
        {!phone && phase === 'connected' && !state.paused && <ActionButton onClick={disconnect}>Disconnect</ActionButton>}
        {!phone && controlReason && <span id={controlReasonId} className={styles.controlReason}>{controlReason}</span>}
      </div>
    </div>}
    <>
      <div className={styles.frame} ref={frame}>
        {endedViewer && !frozen && <p role="note">Session ended. No live output remains in this pane.</p>}
        <div className={styles.host} ref={host} data-fixed={fixed || undefined} data-fit={(observed && state.controlling) || undefined} hidden={frozen} />
        {/* Input is frozen while disconnected: the last observation is text, never a live terminal. */}
        {frozen && <figure className={styles.observation} aria-label="Last observation">
          <pre tabIndex={0}>{snapshot.join('\n')}</pre>
          <figcaption>{endedViewer ? 'Last observed output' : <>Last observation · output after this point was not observed. Reconnect reads this same terminal{binding.current ? ` (epoch ${binding.current.terminal.epoch})` : ''} again and replays what it retained; it never relaunches the agent.</>}</figcaption>
        </figure>}
      </div>
      {!endedViewer && !compact && !phone && panHint && <div className={styles.view}>{panHint}</div>}
      <footer className={styles.footer}>
        {/* Reference 08 order: Output · Progress · ● Connected. */}
        {state.canRepaint && !onRepaint && <ActionButton onClick={() => connection.current?.repaint?.()}>Repaint</ActionButton>}
        {!compact && !endedViewer && <span>{state.outputObservedAtMs && now !== null ? `Output ${formatAge(new Date(now).toISOString(), new Date(state.outputObservedAtMs).toISOString())}` : 'Output unavailable'}</span>}
        {!compact && !manual && !hostShell && (progress || supervisorId) && <span>Progress {progress ?? 'unavailable'}</span>}
        {!endedViewer && <span className={styles.connection} data-phase={phase}><span className={styles.dot} aria-hidden="true" />{!inputEnabled ? 'Ended' : phase === 'connected' ? (compact && headless ? 'Connected · Output only' : 'Connected') : phase === 'connecting' ? 'Connecting' : 'Disconnected'}</span>}
        {/* Phone: the pan hint joins the footer's second line so the terminal keeps its rows. */}
        {!endedViewer && (phone || compact) && panHint}
        {facts && <span className={styles.facts}>{facts}</span>}
        {!compact && !endedViewer && <span className={styles.provenance} title="This is a rendering of the available byte stream. Earlier output may be missing.">{hostShell?'Host shell':manual||attemptId?'Live tmux session':'Resident output · incomplete'}</span>}
      </footer>
      {keyBar && <div className={styles.keys} ref={keys} role="group" aria-label="Terminal keyboard" data-fade-start={keyFade.start || undefined} data-fade-end={keyFade.end || undefined} onScroll={updateKeyFade}>
        <button type="button" ref={typeButton} disabled={!state.controlling} onClick={() => terminal.current?.focus()}>Type</button>
        {KEYS.slice(0, 2).map(([label, name, bytes]) => <button type="button" key={label} disabled={!state.controlling} aria-label={name} onClick={() => send(bytes)}>{label}</button>)}
        <button type="button" className={styles.modifier} disabled={!state.controlling} aria-pressed={ctrl} onClick={() => { setCtrl(!ctrlArmed.current); focusTerminal(); }}>Ctrl</button>
        {KEYS.slice(2).map(([label, name, bytes]) => <button type="button" key={label} disabled={!state.controlling} aria-label={name} onClick={() => send(bytes)}>{label}</button>)}
        <button type="button" onClick={disconnect}>Disconnect</button>
      </div>}
      <p id={helpId} className={phone?styles.help:'visually-hidden'}>{headless?'This agent runs without keyboard input.':phone?'Type to interact. Ctrl+M returns focus to the controls. The Ctrl key applies to the next key only; Ctrl then C sends an interrupt, which does not cancel the task.':'Type to interact. Ctrl+M moves focus outside the terminal. Ctrl+C sends an interrupt.'}</p>
    </>
    {phone && (!compact || (inputEnabled && (phase === 'disconnected' || state.paused))) && <div className={styles.dock} ref={actions} data-terminal-actions>
      {viewSwitch}
      {controlReason && <p id={controlReasonId} className={styles.controlReason}>{controlReason}</p>}
      <div className={styles.actionBar}>
        {/* Message slot (AG-C): the session's durable mailbox message, when offered. */}
        {!hostShell&&<ActionButton disabled={!!messageReason || !onMessage} aria-describedby={messageReason ? messageNoteId : undefined} aria-haspopup="dialog" onClick={event => onMessage?.(event.currentTarget)}>Message</ActionButton>}
        {messageReason && <span id={messageNoteId} className="visually-hidden">{messageReason}</span>}
        <ActionButton aria-label="More terminal actions" aria-haspopup="true" aria-expanded={moreOpen} aria-controls={menuId} onClick={() => setMoreOpen(v => !v)}>…</ActionButton>
        {moreOpen && <div id={menuId} className={styles.more} role="group" aria-label="More terminal actions" onKeyDown={event => { if (event.key === 'Escape') closeMore(); }}>
          <ActionButton autoFocus disabled={endedViewer} onClick={() => { closeMore(); reconnect(); }}>Reconnect</ActionButton>
          <ActionButton disabled={!watching} onClick={() => { closeMore(); disconnect(); }}>Disconnect</ActionButton>
          {onDetails && <ActionButton aria-haspopup="dialog" onClick={() => { const opener = moreButton(); setMoreOpen(false); if (opener) onDetails(opener); }}>Session details</ActionButton>}
        </div>}
      </div>
    </div>}
  </section>;
}

/** Server "now" from the transport's clock sample, ticking once a second while a lease or output time is shown. */
function useServerNow(state: TerminalState) {
  const [, tick] = useState(0);
  const live = !!(state.clock && (state.lease || state.outputObservedAtMs));
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(timer);
  }, [live]);
  return state.clock ? state.clock.serverMs + performance.now() - state.clock.at : null;
}
function countdown(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Phone Terminal | Transcript segmented control (reference 11), a radio group with roving focus.
 * Transcript opens the AG-C Transcript drawer over the still-mounted terminal; closing the drawer
 * returns to Terminal, so the terminal radio is the drawer's focus-return target. */
function OutputViewSwitch({ transcript, onTranscript }: { transcript: boolean; onTranscript: (opener: HTMLElement) => void }) {
  const group = useRef<HTMLDivElement>(null);
  const open = () => { const terminal = group.current?.querySelector<HTMLButtonElement>('[data-view=terminal]'); if (terminal) onTranscript(terminal); };
  function keys(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault(); if (!transcript) open();
  }
  return <div ref={group} className={styles.segments} role="radiogroup" aria-label="Output view" onKeyDown={keys}>
    {([['Terminal', false], ['Transcript', true]] as const).map(([label, value]) =>
      <button key={label} type="button" role="radio" data-view={label.toLowerCase()} aria-checked={transcript === value} tabIndex={transcript === value ? 0 : -1} onClick={() => { if (value && !transcript) open(); }}>{label}</button>)}
  </div>;
}
