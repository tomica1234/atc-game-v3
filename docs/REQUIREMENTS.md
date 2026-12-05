# Requirements Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Project Vision](#1-project-vision)
2. [Functional Requirements](#2-functional-requirements)
3. [Non-Functional Requirements](#3-non-functional-requirements)
4. [MVP Scope Definition](#4-mvp-scope-definition)
5. [Future Expansion Requirements](#5-future-expansion-requirements)
6. [Constraints & Assumptions](#6-constraints--assumptions)
7. [Acceptance Criteria](#7-acceptance-criteria)

---

## 1. Project Vision

### 1.1 Core Concept

Develop a browser-based air traffic control simulation game where the player acts as an ATC controller, managing aircraft safely and efficiently through radio communications and control instructions. The game emphasizes **strategic thinking and foresight** over reflexive action.

### 1.2 Design Philosophy

| Principle | Description |
|-----------|-------------|
| **Strategic > Reflexive** | Players plan ahead, sequence traffic, not react to emergencies constantly |
| **Realistic Foundation** | Based on real ATC procedures, simplified for gameplay clarity |
| **Progressive Complexity** | Start simple (single runway), expand to multi-section control |
| **Safety First** | Collisions and separation violations are critical failures, not minor penalties |
| **Educational Value** | Players learn authentic aviation terminology and procedures |

### 1.3 Target Experience

**For Beginners:**
- Learn ATC basics through guided tutorials
- Single control section (TOWER or GROUND)
- Few aircraft, generous time margins
- Automatic assistance for complex tasks

**For Experienced Players:**
- Manage multiple control sections simultaneously
- Handle weather complications, equipment failures
- Optimize throughput while maintaining safety
- Realistic pressure from tight schedules

### 1.4 Platform & Distribution

- **Primary Platform:** Web browser (Chrome, Firefox, Safari, Edge)
- **Distribution:** Static hosting via GitHub Pages (free)
- **Target Resolution:** 1280×720 minimum, 1920×1080 recommended
- **Input Method:** Mouse-centric with keyboard shortcuts
- **Language:** Japanese UI, English aviation radio communications

---

## 2. Functional Requirements

### 2.1 Core Gameplay Features

#### FR-001: Aircraft Management
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-001.1 | Spawn aircraft at defined positions with flight plans | P0 | ✅ |
| FR-001.2 | Track aircraft state (position, altitude, speed, heading) | P0 | ✅ |
| FR-001.3 | Support multiple aircraft types with different performance | P1 | ⚠️ Partial (3 types) |
| FR-001.4 | Manage aircraft lifecycle (spawn → operate → complete/remove) | P0 | ✅ |
| FR-001.5 | Display aircraft labels with callsign, type, altitude, speed | P0 | ✅ |

#### FR-002: Control Instructions
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-002.1 | Issue takeoff clearance | P0 | ✅ |
| FR-002.2 | Issue landing clearance | P0 | ✅ |
| FR-002.3 | Issue taxi routing instructions | P0 | ✅ |
| FR-002.4 | Issue pushback clearance | P1 | ✅ |
| FR-002.5 | Issue heading/altitude/speed changes | P1 | ⚠️ Basic only |
| FR-002.6 | Issue go-around instruction | P0 | ✅ |
| FR-002.7 | Hold short of runway instruction | P0 | ✅ |
| FR-002.8 | Validate commands against aircraft state before execution | P0 | ✅ |

#### FR-003: Airport Operations
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-003.1 | Model runway as shared resource with occupancy tracking | P0 | ✅ |
| FR-003.2 | Support taxiway network with pathfinding | P0 | ✅ |
| FR-003.3 | Manage parking spots/gates | P0 | ✅ |
| FR-003.4 | Detect runway conflicts (landing + departing simultaneously) | P0 | ✅ |
| FR-003.5 | Calculate runway occupancy time | P1 | ✅ |
| FR-003.6 | Support multiple runways | P2 | ❌ Future |

#### FR-004: Safety Monitoring
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-004.1 | Monitor lateral separation between aircraft | P0 | ✅ |
| FR-004.2 | Monitor vertical separation | P1 | ⚠️ Basic |
| FR-004.3 | Warn player of potential conflicts | P0 | ✅ |
| FR-004.4 | Detect runway incursions | P0 | ✅ |
| FR-004.5 | Enforce minimum separation standards | P0 | ✅ |

#### FR-005: Scenario System
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-005.1 | Load scenario from JSON definition | P0 | ✅ |
| FR-005.2 | Schedule aircraft arrivals/departures via timetable | P0 | ✅ |
| FR-005.3 | Define scenario start/end conditions | P0 | ✅ |
| FR-005.4 | Track completion status per aircraft | P1 | ✅ |
| FR-005.5 | Support custom scenarios (user-created) | P3 | ❌ Future |

#### FR-006: Scoring & Feedback
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-006.1 | Calculate safety score (separation violations, collisions) | P0 | ✅ |
| FR-006.2 | Calculate efficiency score (delays, route deviations) | P1 | ⚠️ Basic |
| FR-006.3 | Display end-of-scenario summary | P0 | ✅ |
| FR-006.4 | Show real-time warnings and alerts | P0 | ✅ |
| FR-006.5 | Track statistics (aircraft handled, delays, go-arounds) | P1 | ✅ |

### 2.2 User Interface Requirements

#### FR-007: Main Display
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-007.1 | Top-down 2D radar/map view | P0 | ✅ |
| FR-007.2 | Zoom and pan controls (mouse wheel, drag) | P0 | ✅ |
| FR-007.3 | Aircraft selection by clicking | P0 | ✅ |
| FR-007.4 | Display planned paths and predictions | P1 | ⚠️ Basic |
| FR-007.5 | Switch between airport detail view and wide-area radar | P2 | ❌ Future |

#### FR-008: Flight Strip Panel (Left Side)
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-008.1 | List all active aircraft with key info | P0 | ✅ |
| FR-008.2 | Show callsign, type, status, scheduled time | P0 | ✅ |
| FR-008.3 | Highlight aircraft awaiting instructions | P0 | ✅ |
| FR-008.4 | Filter/sort by status, type, priority | P2 | ❌ Future |
| FR-008.5 | Click to select aircraft on map | P0 | ✅ |

#### FR-009: Control Panel (Right Side)
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-009.1 | Display selected aircraft details | P0 | ✅ |
| FR-009.2 | Show available commands based on current state | P0 | ✅ |
| FR-009.3 | Command buttons with validation feedback | P0 | ✅ |
| FR-009.4 | Numerical input for altitude/speed/heading | P1 | ⚠️ Presets only |
| FR-009.5 | Display current clearances and instructions | P0 | ✅ |

#### FR-010: Radio Log (Bottom)
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-010.1 | Display all radio communications chronologically | P0 | ✅ |
| FR-010.2 | Show pilot requests and controller responses | P0 | ✅ |
| FR-010.3 | Color-code by importance (normal, warning, critical) | P1 | ✅ |
| FR-010.4 | Audio playback of messages (Web Speech API) | P1 | ✅ |
| FR-010.5 | Scrollable history with auto-scroll toggle | P1 | ✅ |

### 2.3 Simulation Requirements

#### FR-011: Aircraft Motion
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-011.1 | Continuous position updates (no teleportation) | P0 | ✅ |
| FR-011.2 | Realistic acceleration/deceleration curves | P0 | ✅ |
| FR-011.3 | Coordinated turns with bank angle physics | P0 | ✅ |
| FR-011.4 | Climb/descent at realistic rates | P0 | ✅ |
| FR-011.5 | Ground taxiing along taxiway centerlines | P0 | ✅ |
| FR-011.6 | Takeoff roll with rotation at Vr speed | P0 | ✅ |
| FR-011.7 | Landing flare and touchdown detection | P0 | ✅ |
| FR-011.8 | Go-around procedure execution | P0 | ✅ |

#### FR-012: Determinism
| ID | Requirement | Priority | MVP? |
|----|-------------|----------|------|
| FR-012.1 | Same seed + same commands = identical results | P0 | ✅ |
| FR-012.2 | Fixed timestep simulation (60 Hz) | P0 | ✅ |
| FR-012.3 | No dependency on frame rate or system clock | P0 | ✅ |
| FR-012.4 | Seeded RNG for all random elements | P0 | ✅ |
| FR-012.5 | Replay capability from command log | P2 | ❌ Future |

---

## 3. Non-Functional Requirements

### 3.1 Performance

| ID | Requirement | Target | Measurement Method |
|----|-------------|--------|-------------------|
| NFR-001 | Stable frame rate | 60 FPS with 30 aircraft | Chrome DevTools profiler |
| NFR-002 | Simulation speed | Real-time up to 10x speed | Headless benchmark |
| NFR-003 | Memory usage | < 200 MB for typical scenario | Browser task manager |
| NFR-004 | Load time | < 5 seconds initial load | Lighthouse audit |
| NFR-005 | Input latency | < 100ms command response | Manual testing |

### 3.2 Reliability

| ID | Requirement | Target |
|----|-------------|--------|
| NFR-006 | Crash-free operation | Zero crashes during normal gameplay |
| NFR-007 | State consistency | No corrupted states after save/load |
| NFR-008 | Error recovery | Graceful handling of invalid data |
| NFR-009 | Deterministic bugs | Reproducible via seed + command log |

### 3.3 Maintainability

| ID | Requirement | Target |
|----|-------------|--------|
| NFR-010 | Code coverage | > 80% for core/domain layers |
| NFR-011 | Type safety | Strict TypeScript, zero `any` in production code |
| NFR-012 | Documentation | All public APIs documented with JSDoc |
| NFR-013 | Linting | Zero ESLint errors, warnings addressed |

### 3.4 Accessibility

| ID | Requirement | Target |
|----|-------------|--------|
| NFR-014 | Color independence | Status indicated by shape/text, not color alone |
| NFR-015 | Keyboard navigation | All commands accessible via keyboard shortcuts |
| NFR-016 | Text scaling | UI remains readable at 125%, 150% zoom |

### 3.5 Compatibility

| ID | Requirement | Target |
|----|-------------|--------|
| NFR-017 | Browser support | Chrome 100+, Firefox 100+, Safari 15+, Edge 100+ |
| NFR-018 | OS support | Windows, macOS, Linux |
| NFR-019 | No backend required | Fully client-side application |
| NFR-020 | Offline capable | Works without internet after initial load |

---

## 4. MVP Scope Definition

### 4.1 MVP Goal

Deliver a **playable, complete experience** with:
- Single fictional airport with one runway
- 5-10 aircraft per scenario (mix of arrivals/departures)
- Full departure and arrival cycles
- Basic safety monitoring
- Tutorial + 2 challenge scenarios
- Runs entirely in browser on GitHub Pages

### 4.2 MVP Feature Set

#### ✅ IN SCOPE (P0 - Must Have)

**Simulation:**
- [x] Fixed timestep simulation engine (60 Hz)
- [x] Deterministic execution with seeded RNG
- [x] Aircraft physics (acceleration, turns, climb/descent)
- [x] Ground movement along taxiways
- [x] Takeoff/landing procedures
- [x] Runway occupancy tracking
- [x] Basic separation monitoring

**Gameplay:**
- [x] Issue takeoff/landing clearances
- [x] Taxi routing with pathfinding
- [x] Pushback clearance
- [x] Go-around instruction
- [x] Hold short instruction
- [x] Aircraft selection and command interface
- [x] Radio log with text display

**UI:**
- [x] Top-down 2D map view (Canvas 2D)
- [x] Flight strip panel (left)
- [x] Control panel (right)
- [x] Radio log (bottom)
- [x] Zoom/pan controls
- [x] Dark theme

**Content:**
- [x] 1 fictional airport (single runway, 4-6 gates, 5+ taxiways)
- [x] 3 aircraft types (narrow-body, wide-body, regional jet)
- [x] 3 scenarios (tutorial, single-runway ops, rush hour)
- [x] Basic scoring system

**Quality:**
- [x] Unit tests for core logic (> 70% coverage)
- [x] Integration tests for aircraft lifecycle
- [x] E2E test for tutorial completion
- [x] Works on Chrome/Firefox/Safari

#### ⚠️ PARTIALLY IN SCOPE (P1 - Nice to Have)

**Simulation:**
- Vertical separation monitoring (basic)
- Fuel consumption model (simplified)
- Wind effects (constant wind only)

**UI:**
- Preset buttons for common commands (not free-form input)
- Basic audio via Web Speech API (with text fallback)

**Content:**
- 2 additional aircraft types
- Weather variations (clear, cloudy)

#### ❌ OUT OF SCOPE (P2/P3 - Future Phases)

- Multiple runways
- Multiple control sections (DEL/GND/TWR/DEP/APP simultaneously)
- 3D rendering
- Real airport data (Itami, Haneda, etc.)
- Scenario editor
- Replay system
- Multiplayer
- Advanced weather (rain, fog, wind shear)
- Equipment failures
- Emergency procedures beyond go-around
- Mobile/touch support

### 4.3 MVP Acceptance Criteria

The MVP is considered **complete** when:

1. ✅ A player can complete the tutorial scenario without external help
2. ✅ Departing aircraft operate normally from gate → takeoff → exit airspace
3. ✅ Arriving aircraft operate normally from entry → landing → gate
4. ✅ Player can manage both arrivals and departures on same runway safely
5. ✅ No aircraft takes off or lands without explicit player clearance
6. ✅ Conflicts caused by inappropriate instructions are detected and warned
7. ✅ Simulation behavior is identical regardless of time scaling (1x, 2x, 5x)
8. ✅ Game runs stably with 10 concurrent aircraft at 60 FPS
9. ✅ All automated tests pass (unit, integration, E2E)
10. ✅ Deployed to GitHub Pages and accessible via URL

### 4.4 MVP Timeline Estimate

| Phase | Duration | Deliverables |
|-------|----------|--------------|
| **Phase 1: Infrastructure** | 2 weeks | Project setup, types, clock, RNG, basic physics |
| **Phase 2: Autonomous Flight** | 2 weeks | Aircraft control, state machines, basic rendering |
| **Phase 3: Airport & Ground** | 2 weeks | Taxiway graph, pathfinding, ground movement |
| **Phase 4: Takeoff/Landing** | 2 weeks | Runway management, full departure/arrival cycles |
| **Phase 5: MVP Completion** | 2 weeks | UI polish, scenarios, scoring, testing, deployment |
| **Total MVP** | **10 weeks** | Playable game on GitHub Pages |

---

## 5. Future Expansion Requirements

### 5.1 Phase 6+: Real-World Airports

- Osaka International Airport (RJOO/Itami) as first real airport
- Two parallel runways with independent approaches
- Authentic taxiway layout from official charts
- Data sourced from public aviation databases (OurAirports, OpenStreetMap)
- License verification for all imported data

### 5.2 Phase 7+: Full ATC Experience

- All five control sections: DELIVERY, GROUND, TOWER, DEPARTURE, APPROACH
- Control handover procedures between sections
- Automated controllers for unassigned sections
- Aircraft-specific performance models (10+ types)
- Wake turbulence categories and separation rules
- Advanced weather systems (wind, visibility, precipitation)

### 5.3 Phase 8+: Content Expansion

- Scenario editor for user-created content
- Replay system with timeline scrubbing
- Additional airports (Haneda, Narita, Kansai, Fukuoka, New Chitose)
- Special events (VIP movements, emergency landings, exercises)
- Career mode with progression

### 5.4 Phase 9+: 3D Rendering

- Three.js-based 3D renderer alongside 2D view
- Simultaneous 2D radar + 3D airport display
- Controller tower perspective view
- Aircraft tracking camera (follow selected aircraft)
- Free camera mode for observation
- Day/night cycle transitions
- Airport lighting at night
- Aircraft-specific 3D models (glTF format)
- Airline liveries

### 5.5 Phase 10+: Polish & Optimization

- Web Worker for simulation offloading
- Spatial partitioning for large scenarios (100+ aircraft)
- Performance profiling and optimization
- Mobile-responsive UI (tablet support)
- Accessibility improvements (screen reader, high contrast)
- Localization (English UI option)

---

## 6. Constraints & Assumptions

### 6.1 Technical Constraints

| Constraint | Impact | Mitigation |
|------------|--------|------------|
| **No backend** | All logic must run client-side | Static hosting, localStorage for saves |
| **Free tools only** | No paid APIs or services | Use open-source libraries, Web Speech API |
| **Browser compatibility** | Must work on major browsers | Test on Chrome/Firefox/Safari/Edge |
| **No copyrighted assets** | Cannot use images/audio from commercial games | Create original assets or use CC0 sources |

### 6.2 Design Constraints

| Constraint | Rationale |
|------------|-----------|
| **Simplified physics** | Full aerodynamic simulation unnecessary for gameplay |
| **Abstracted procedures** | Real ATC too complex for casual players; simplify while retaining authenticity |
| **Single-player focus** | Multiplayer adds massive complexity; defer to future |
| **Japanese UI / English radio** | Target audience is Japanese speakers learning aviation English |

### 6.3 Assumptions

| Assumption | Validation Needed |
|------------|-------------------|
| Players have basic computer literacy | User testing with target audience |
| Mouse-centric input is acceptable | Verify no keyboard-required actions block gameplay |
| 1280×720 minimum resolution is sufficient | Confirm UI readability at this size |
| Web Speech API quality is "good enough" | A/B test with text-only fallback |
| 10-week MVP timeline is realistic | Review after Phase 1 completion |

---

## 7. Acceptance Criteria

### 7.1 Definition of Done (Per Feature)

A feature is considered **done** when:

1. ✅ Implementation matches specification in this document
2. ✅ Unit tests written and passing (> 80% code coverage for new code)
3. ✅ Integration tests cover happy path and key edge cases
4. ✅ Code reviewed by team lead (or self-reviewed with checklist)
5. ✅ No ESLint errors or warnings
6. ✅ TypeScript strict mode passes with zero errors
7. ✅ Manual testing confirms functionality in browser
8. ✅ Documentation updated (if applicable)
9. ✅ Performance impact measured and acceptable

### 7.2 MVP Release Criteria

The MVP release is approved when:

1. ✅ All P0 requirements implemented and tested
2. ✅ All acceptance criteria in Section 4.3 met
3. ✅ Zero critical bugs (crashes, data loss, unwinnable states)
4. ✅ Performance targets met (NFR-001 through NFR-005)
5. ✅ Deployed to GitHub Pages and verified accessible
6. ✅ Tutorial scenario completable by new player without assistance
7. ✅ At least 2 challenge scenarios provide engaging difficulty curve
8. ✅ README.md includes setup instructions and screenshots

### 7.3 Post-MVP Validation

After MVP launch, collect feedback on:

- **Fun factor:** Is the game enjoyable? Do players want to continue?
- **Learning curve:** Was the tutorial effective? Where did players struggle?
- **Performance:** Any reports of lag or crashes?
- **Confusion points:** Which commands/UI elements confused players?
- **Feature requests:** What do players want most for next phase?

Use this feedback to prioritize Phase 6+ development.

---

## Appendix A: Requirement Priority Legend

| Priority | Meaning | MVP Treatment |
|----------|---------|---------------|
| **P0** | Critical - Game unplayable without it | Must implement |
| **P1** | Important - Significantly impacts experience | Should implement if time permits |
| **P2** | Desirable - Enhances experience but not essential | Defer to post-MVP |
| **P3** | Future - Long-term vision item | Explicitly out of MVP scope |

---

## Appendix B: Glossary

| Term | Definition |
|------|-----------|
| **ATC** | Air Traffic Control |
| **IFR** | Instrument Flight Rules |
| **VFR** | Visual Flight Rules |
| **SID** | Standard Instrument Departure |
| **STAR** | Standard Terminal Arrival Route |
| **ILS** | Instrument Landing System |
| **ROT** | Runway Occupancy Time |
| **GA** | General Aviation (non-commercial flights) |
| **CTAF** | Common Traffic Advisory Frequency |
| **ATIS** | Automatic Terminal Information Service |

---

**Document Status:** ✅ Draft Complete - Ready for Stakeholder Review  
**Next Action:** Approve/reject requirements before proceeding to detailed design documents