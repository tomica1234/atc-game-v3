/**
 * Stylesheet for the UI shell, injected once at startup.
 *
 * Lives in TypeScript rather than a .css file so the build has one fewer asset to wire up and the
 * styles ship inside the same bundle as the code that needs them. Dark theme throughout, per the
 * design doc: it reduces eye strain over long sessions and matches the radar aesthetic.
 */

export const UI_STYLES = `
  /* Taxi route choice buttons. */
  .taxi-choice-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid #2f3b4a;
  }

  .taxi-choice-label {
    font-size: 12px;
    color: #94a3b8;
  }

  .btn-selected {
    border-color: #fbbf24 !important;
    background: #2a2410 !important;
  }

  /* Post-shift result overlay. */
  .atc-result {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(6, 9, 14, 0.72);
    z-index: 40;
  }

  .atc-result-panel {
    background: #131a24;
    border: 1px solid #2f3b4a;
    border-radius: 10px;
    padding: 26px 32px;
    min-width: 380px;
    max-width: 560px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    color: #e2e8f0;
  }

  .atc-result-panel h2 {
    margin: 0;
    font-size: 22px;
  }

  .atc-result-grade {
    font-size: 18px;
    font-weight: 600;
    color: #fbbf24;
  }

  .atc-result-breakdown {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: #cbd5e1;
  }

  .atc-result-events {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 12px;
    color: #94a3b8;
    border-top: 1px solid #2f3b4a;
    padding-top: 10px;
  }

:root {
  color-scheme: dark;

  --bg: #0a0e14;
  --panel: #11161f;
  --panel-border: #1e2733;
  --text: #e2e8f0;
  --text-dim: #94a3b8;
  --text-faint: #64748b;
  --accent: #fbbf24;
  --dep: #4ade80;
  --arr: #60a5fa;
  --warn: #f59e0b;
  --danger: #ef4444;

  --font-data: ui-monospace, "SFMono-Regular", Menlo, monospace;
  --font-ui: system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
}

* {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  height: 100%;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 14px;
  overflow: hidden;
}

#app {
  height: 100%;
}

.shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
}

/* --- Top bar -------------------------------------------------------------- */

.top-bar .duty {
  font-size: 12px;
  color: var(--accent);
  padding: 0 6px;
}

.stage-name {
  color: var(--text);
  font-weight: 600;
}

.top-bar .progress,
.top-bar .weather,
.top-bar .runway-info,
.top-bar .safety {
  color: var(--text-faint);
  font-size: 12px;
}

.top-bar .safety[data-level='good'] {
  color: #4ade80;
}

.top-bar .safety[data-level='warn'] {
  color: #fbbf24;
}

.top-bar .safety[data-level='bad'] {
  color: #f87171;
}

.top-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 14px;
  background: var(--panel);
  border-bottom: 1px solid var(--panel-border);
  flex: 0 0 auto;
}

.brand {
  font-weight: 600;
  letter-spacing: 0.02em;
}

.clock,
.score {
  font-family: var(--font-data);
  color: var(--text-dim);
}

.spacer {
  flex: 1 1 auto;
}

/* --- Main area ------------------------------------------------------------ */

.main {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.panel {
  display: flex;
  flex-direction: column;
  background: var(--panel);
  border-right: 1px solid var(--panel-border);
  min-height: 0;
}

.panel-right {
  border-right: none;
  border-left: 1px solid var(--panel-border);
}

.panel-left {
  width: 240px;
  flex: 0 0 240px;
}

.panel-right {
  width: 320px;
  flex: 0 0 320px;
}

.panel-title {
  margin: 0;
  padding: 8px 12px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-dim);
  text-transform: none;
  border-bottom: 1px solid var(--panel-border);
  flex: 0 0 auto;
}

.center {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.map-viewport {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  background: #101a21;
  touch-action: none;
  cursor: crosshair;
}

.map {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.map-labels {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.map-label {
  position: absolute;
  left: var(--map-x);
  top: var(--map-y);
  transform: translate(-50%, -50%);
  padding: 2px 5px;
  color: #e7f0f6;
  border-radius: 3px;
  background: #12232de8;
  white-space: nowrap;
  font: 600 10px/1.3 var(--font-data);
}

.map-label--runway {
  transform: translate(-50%, -100%);
  border: 1px solid #e0ebea9c;
  font-size: 14px;
}

.map-label--runway.active-runway {
  color: #f8e1a1;
  border-color: #f4cb65;
}

.map-label--taxiway {
  color: #ffdc86;
}

.map-label--stand {
  color: #d9e6df;
  background: #243641d9;
}

.map-label--aircraft {
  z-index: 1;
  transform: translate(10px, calc(-100% - 8px));
  border-left: 2px solid #a0f0b1;
  box-shadow: 0 1px 4px #101a21aa;
  font-size: 11px;
}

.map-label--aircraft.arrival {
  border-left-color: #60c7ff;
}

.map-label--aircraft.pending {
  outline: 1px solid #efbd59;
}

.map-label--aircraft.selected {
  z-index: 2;
  color: #101a21;
  background: #ffe2a1;
}


.camera-bar:not([hidden]) {
  position:absolute; bottom:10px; left:10px; right:10px; z-index:3;
  display:flex; gap:3px; overflow-x:auto; width:fit-content; max-width:calc(100% - 20px);
  padding:4px; background:#112330ea; border:1px solid #ffffff33; border-radius:7px;
}
.camera-bar .btn{white-space:nowrap;font-size:12px;padding:7px 10px}
.camera-bar .btn[aria-pressed=true]{background:#9ce4ed;color:#102737}
.next-request {margin:4px 8px;flex-shrink:0}
.next-request:enabled{background:#ffcf78;color:#241b11;font-weight:bold}
.map-viewport .map-mode {bottom:58px;}
.map-mode {
  position: absolute;
  left: 10px;
  bottom: 10px;
  padding: 6px 9px;
  background: #12232dec;
  border: 1px solid #73858b75;
  border-radius: 4px;
  color: #eef4f7;
  font-size: 11px;
  pointer-events: none;
}

.map-runways {
  position: absolute;
  top: 10px;
  left: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  pointer-events: none;
}

.map-runways span {
  padding: 5px 7px;
  border: 1px solid #779394;
  border-radius: 4px;
  background: #12232dec;
  color: #ebf6f1;
  font: 600 11px var(--font-data);
}

.map-runways .runway-occupied {
  border-color: #e5a648;
  color: #ffdc93;
}

.top-bar [aria-pressed="true"], .btn.btn-pending-request {
  background: #223846;
  border-color: #769fb3;
  color: #e8f6ff;
}

.command-flight {
  padding: 5px 12px 0;
  font: 600 12px var(--font-data);
  color: #eff5fa;
}

.radio-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.btn.radio-action {
  padding: 2px 6px;
  font-size: 11px;
}

@media (max-width: 920px) {
  .panel-left { max-width: 24%; }
  .panel-right { max-width: 29%; }
}

@media (max-width: 640px) {
  .main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-rows: minmax(140px, 1.35fr) minmax(85px, 1fr);
  }
  .main .center { grid-area: 1 / 1 / 2 / 3; }
  .main .panel-left, .main .panel-right { width: auto; max-width: none; }
  .main .panel-left { grid-area: 2 / 1; }
  .main .panel-right { grid-area: 2 / 2; }
  .top-bar { gap: 5px 8px; padding: 6px 8px; }
  .top-bar .spacer { display: none; }
  .shell { height: 100dvh; }
}

.status-line {
  flex: 0 0 auto;
  position: relative;
  z-index: 1;
  padding: 4px 12px;
  font-family: var(--font-data);
  font-size: 12px;
  color: var(--text-faint);
  background: var(--panel);
  border-top: 1px solid var(--panel-border);
  min-height: 24px;
}

/* --- Flight strips -------------------------------------------------------- */

.strip-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 6px;
}

.strip {
  width: 100%;
  color: inherit;
  font: inherit;
  text-align: left;
  display: flex;
  gap: 6px;
  padding: 6px 8px;
  margin-bottom: 4px;
  background: #0d1219;
  border: 1px solid var(--panel-border);
  border-left: 3px solid var(--text-faint);
  cursor: pointer;
}

.strip:hover {
  background: #131a24;
}

.strip-selected {
  border-color: var(--accent);
  border-left-color: var(--accent);
}

.strip-alert {
  color: var(--warn);
  font-size: 10px;
  line-height: 1.2;
}

.strip-body {
  flex: 1 1 auto;
  min-width: 0;
}

.strip-line1 {
  display: flex;
  gap: 6px;
  align-items: baseline;
}

.callsign {
  font-family: var(--font-data);
  font-weight: 600;
}

.callsign.dep {
  color: var(--dep);
}

.callsign.arr {
  color: var(--arr);
}

.strip-type {
  font-size: 11px;
  color: var(--text-faint);
}

.strip-line2 {
  display: block;
  font-family: var(--font-data);
  font-size: 11px;
  color: var(--text-dim);
}

.strip-line4 {
  display: block;
  font-size: 10px;
  color: var(--text-faint);
}

.strip-line3 {
  display: block;
  font-size: 11px;
  color: var(--text-faint);
}

/* --- Detail panel -------------------------------------------------------- */

.panel-warnings {
  flex: 0 0 auto;
  max-height: 140px;
  overflow-y: auto;
  padding: 6px 8px;
  border-top: 1px solid #1c2530;
}

.warning-row {
  font-size: 11px;
  padding: 3px 0;
  border-bottom: 1px solid #161d27;
  color: var(--text-dim);
}

.warning-ground_conflict,
.warning_separation_violation {
  color: #e05c5c;
}

.warning_separation_warning,
.warning_landing_spacing_violation,
.warning_mixed_operation_conflict,
.warning_unauthorized_runway_entry {
  color: #d9a441;
}

.panel-detail {
  flex: 0 0 auto;
  padding: 8px 12px;
  border-top: 1px solid var(--panel-border);
  background: #0d1219;
}

.detail-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 10px;
  font-size: 12px;
}

.detail-label {
  color: var(--text-faint);
}

.detail-value {
  font-family: var(--font-data);
  color: var(--text);
  text-align: right;
}

/* --- Radio log ----------------------------------------------------------- */

.radio-section-tabs {
  display: flex;
  gap: 4px;
  padding: 4px 0 6px;
  border-bottom: 1px solid #1c2530;
  margin-bottom: 4px;
}

.btn-radio-tab {
  font-size: 10px;
  padding: 2px 8px;
  background: #1a222d;
  border: 1px solid #2a3542;
  color: var(--text-dim);
  cursor: pointer;
}

.btn-radio-tab.btn-selected {
  background: #2c3e50;
  border-color: #4a90d9;
  color: var(--text);
}

.radio-log {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 6px 8px;
}

.radio-row {
  display: flex;
  gap: 8px;
  padding: 5px 0;
  border-bottom: 1px solid #161d27;
}

.radio-time {
  font-family: var(--font-data);
  font-size: 11px;
  color: var(--text-faint);
  flex: 0 0 auto;
}

.radio-body {
  flex: 1 1 auto;
  min-width: 0;
}

.radio-from {
  font-size: 11px;
  color: var(--text-dim);
}

.radio-text {
  font-family: var(--font-data);
  font-size: 12px;
  line-height: 1.4;
  word-break: break-word;
}

.radio-ja {
  font-size: 11px;
  color: var(--text-faint);
  margin-top: 2px;
}

.radio-unacked {
  background: rgba(245, 158, 11, 0.07);
}

.radio-urgent .radio-from,
.radio-emergency .radio-from {
  color: var(--warn);
  font-weight: 600;
}

.radio-emergency {
  background: rgba(239, 68, 68, 0.1);
}

/* --- Command panel ------------------------------------------------------- */

.panel-command {
  position: relative;
  z-index: 2;
  flex: 0 0 auto;
  padding: 8px 14px 12px;
  background: var(--panel);
  border-top: 1px solid var(--panel-border);
}

.command-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

/* --- Controls ------------------------------------------------------------ */

.btn {
  padding: 5px 10px;
  background: #1a2230;
  color: var(--text);
  border: 1px solid #2a3547;
  border-radius: 3px;
  font-family: var(--font-ui);
  font-size: 12px;
  cursor: pointer;
}

.btn:hover {
  background: #232d3d;
}

.btn:active {
  background: #2c3849;
}

.btn-command {
  border-color: #3a4a63;
}

.hint {
  margin: 4px 0;
  font-size: 12px;
  color: var(--text-faint);
}

  /* Phase B: Operation instruction panel. */
  .instruction-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    background: #1a2332;
    border: 1px solid #2f3b4a;
    border-radius: 4px;
    margin-top: 8px;
  }

  .instruction-header {
    display: flex;
    gap: 4px;
    border-bottom: 1px solid #2f3b4a;
    padding-bottom: 6px;
  }

  .instruction-tab {
    padding: 4px 10px;
    background: #0d1520;
    border: 1px solid #2f3b4a;
    color: #8899aa;
    cursor: pointer;
    font-size: 12px;
    border-radius: 3px 3px 0 0;
  }

  .instruction-tab.active {
    background: #1a2332;
    color: #ffffff;
    border-bottom-color: #1a2332;
  }

  .instruction-value-row {
    display: flex;
    align-items: center;
    gap: 8px;
    justify-content: center;
  }

  .instruction-display {
    font-size: 24px;
    font-weight: bold;
    color: #ffffff;
    font-family: monospace;
    min-width: 100px;
    text-align: center;
  }

  .instruction-toggle {
    padding: 2px 6px;
    background: #2f3b4a;
    border: 1px solid #4a5a6a;
    color: #aabbcc;
    cursor: pointer;
    font-size: 11px;
    border-radius: 3px;
  }

  .instruction-eta {
    font-size: 12px;
    color: #8899aa;
  }

  .instruction-adjust-row {
    display: flex;
    gap: 4px;
    justify-content: center;
    flex-wrap: wrap;
  }

  .instruction-adjust,
  .instruction-preset {
    padding: 4px 8px;
    background: #0d1520;
    border: 1px solid #2f3b4a;
    color: #ccddef;
    cursor: pointer;
    font-size: 12px;
    border-radius: 3px;
    min-width: 40px;
  }

  .instruction-adjust:hover,
  .instruction-preset:hover {
    background: #1a2a3a;
    border-color: #4a6a8a;
  }

  .instruction-preview {
    text-align: center;
    padding: 6px;
    background: #0d1520;
    border: 1px solid #2f3b4a;
    border-radius: 3px;
    color: #88bbee;
    font-size: 13px;
    font-family: monospace;
  }

  .instruction-action-row {
    display: flex;
    gap: 8px;
    justify-content: center;
  }

  .instruction-execute {
    padding: 6px 20px;
    background: #1a4a2a;
    border: 1px solid #2a6a3a;
    color: #ffffff;
    cursor: pointer;
    font-size: 13px;
    border-radius: 3px;
  }

  .instruction-execute:hover {
    background: #2a6a3a;
  }

  .instruction-cancel {
    padding: 6px 16px;
    background: #3a1a1a;
    border: 1px solid #5a2a2a;
    color: #ccaaaa;
    cursor: pointer;
    font-size: 13px;
    border-radius: 3px;
  }

  .instruction-cancel:hover {
    background: #4a2a2a;
  }

  /* Phase B: Runway selection panel. */
  .runway-selection-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    background: #1a2332;
    border: 1px solid #2f3b4a;
    border-radius: 4px;
    margin-top: 8px;
  }

  .rs-header {
    font-size: 14px;
    font-weight: bold;
    color: #ffffff;
    text-align: center;
    padding-bottom: 6px;
    border-bottom: 1px solid #2f3b4a;
  }

  .rs-wind-info {
    font-size: 12px;
    color: #8899aa;
    text-align: center;
  }

  .rs-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .rs-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px;
    background: #0d1520;
    border: 1px solid #2f3b4a;
    border-radius: 3px;
  }

  .rs-label {
    font-weight: bold;
    color: #ffffff;
    min-width: 100px;
  }

  .rs-component {
    font-size: 12px;
    color: #aabbcc;
    min-width: 90px;
  }

  .rs-component.favorable {
    color: #88dd88;
  }

  .rs-component.unfavorable {
    color: #dd8888;
  }

  .rs-select {
    padding: 4px 12px;
    background: #1a4a2a;
    border: 1px solid #2a6a3a;
    color: #ffffff;
    cursor: pointer;
    font-size: 12px;
    border-radius: 3px;
    margin-left: auto;
  }

  .rs-select:hover {
    background: #2a6a3a;
  }

  .rs-cancel {
    padding: 4px 12px;
    background: #3a1a1a;
    border: 1px solid #5a2a2a;
    color: #ccaaaa;
    cursor: pointer;
    font-size: 12px;
    border-radius: 3px;
    align-self: center;
  }

  .rs-cancel:hover {
    background: #4a2a2a;
  }
`;
