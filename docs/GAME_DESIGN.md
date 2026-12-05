# Game Design Document

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Game Overview](#1-game-overview)
2. [Core Gameplay Loop](#2-core-gameplay-loop)
3. [Player Experience Design](#3-player-experience-design)
4. [Control Sections & Responsibilities](#4-control-sections--responsibilities)
5. [Aircraft Operations](#5-aircraft-operations)
6. [Scoring System](#6-scoring-system)
7. [Difficulty Progression](#7-difficulty-progression)
8. [Tutorial Design](#8-tutorial-design)
9. [UI/UX Principles](#9-uiux-principles)
10. [Content Roadmap](#10-content-roadmap)

---

## 1. Game Overview

### 1.1 Elevator Pitch

**"You are the air traffic controller. Plan ahead, communicate clearly, and keep every aircraft safe. One wrong instruction could cause a catastrophe."**

A strategic simulation game where players manage airport operations through radio communications, balancing safety against efficiency across multiple aircraft simultaneously.

### 1.2 Target Audience

| Segment | Description | Needs |
|---------|-------------|-------|
| **Aviation Enthusiasts** | People interested in real ATC procedures | Authentic terminology, realistic workflows |
| **Strategy Gamers** | Players who enjoy planning and optimization | Deep strategic depth, meaningful choices |
| **Simulation Fans** | Fans of management/simulation games | Progressive complexity, clear feedback |
| **Casual Learners** | Curious players wanting to learn ATC basics | Gentle tutorial, forgiving difficulty |

### 1.3 Unique Selling Points

1. **Authentic but accessible**: Based on real Japanese ATC procedures, simplified for gameplay
2. **Strategic depth**: Every decision has trade-offs (safety vs speed, efficiency vs caution)
3. **Progressive mastery**: Start with single runway, expand to full multi-section control
4. **Educational value**: Learn aviation English phraseology naturally through play
5. **Browser-based**: No installation required, instant access via URL

### 1.4 Inspiration & References

| Source | What We Learn | What We Avoid |
|--------|---------------|---------------|
| **"Boku wa Koukuu Chokousha 4"** | Core ATC gameplay loop, Japanese airport setting | Over-complexity for newcomers |
| **ATC Simulator (Luxembourg)** | Scoring mechanics, time pressure elements | Lack of progressive difficulty |
| **Vector Tango** | Route drawing innovation, star rating system | Not focused on procedural ATC |
| **Real-world ATC** | Authentic procedures, radio phraseology | Too complex for casual players |

---

## 2. Core Gameplay Loop

### 2.1 The Minute-by-Minute Cycle

```
┌─────────────────────────────────────────────────────────┐
│                    OBSERVE                               │
│  • Scan radar display for aircraft positions            │
│  • Check flight strips for pending requests             │
│  • Monitor radio log for pilot questions                │
│  • Assess runway/taxiway congestion                     │
└───────────────────────┬─────────────────────────────────┘
                        ↓
┌─────────────────────────────────────────────────────────┐
│                    DECIDE                                │
│  • Prioritize which aircraft needs attention first      │
│  • Determine appropriate instructions                   │
│  • Consider future implications (sequencing, spacing)   │
│  • Weigh safety vs efficiency trade-offs                │
└───────────────────────┬─────────────────────────────────┘
                        ↓
┌─────────────────────────────────────────────────────────┐
│                    ACT                                    │
│  • Select aircraft on map or from flight strip          │
│  • Issue command via control panel buttons              │
│  • Confirm instruction was accepted (radio readback)    │
│  • Monitor execution progress                           │
└───────────────────────┬─────────────────────────────────┘
                        ↓
┌─────────────────────────────────────────────────────────┐
│                    FEEDBACK                              │
│  • Aircraft responds to instruction (autopilot engages) │
│  • Radio confirms clearance ("Cleared for takeoff")     │
│  • Warnings appear if conflict detected                 │
│  • Score updates based on outcomes                      │
└───────────────────────┬─────────────────────────────────┘
                        ↓
                  (Repeat cycle)
```

### 2.2 Session Structure

**Typical Scenario (15-30 minutes):**

| Phase | Duration | Player Activity |
|-------|----------|-----------------|
| **Briefing** | 30 sec | Read scenario objective, view initial traffic |
| **Early Operations** | 5-10 min | Few aircraft, learn rhythm, establish flow |
| **Peak Traffic** | 10-15 min | Multiple simultaneous demands, high workload |
| **Wind Down** | 3-5 min | Last arrivals/departures, resolve loose ends |
| **Debrief** | 1 min | View score summary, improvements suggested |

### 2.3 Player Agency & Decision Points

Players make meaningful choices at every step:

| Decision Type | Examples | Trade-offs |
|---------------|----------|------------|
| **Sequencing** | Which aircraft lands first? | Fuel priority vs schedule adherence |
| **Routing** | Which taxiway to use? | Shorter path vs congestion avoidance |
| **Speed Control** | Speed up or slow down aircraft? | On-time performance vs spacing buffer |
| **Go-Around** | Accept unstable approach or send around? | Safety margin vs delay penalty |
| **Holding** | Hold aircraft airborne or on ground? | Airspace usage vs gate availability |

**Design Principle:** Every decision should have **non-obvious optimal solution** that rewards foresight.

---

## 3. Player Experience Design

### 3.1 Emotional Arc

We want players to feel:

| Emotion | When It Should Occur | How We Create It |
|---------|---------------------|------------------|
| **Calm focus** | Early game, learning phase | Simple scenarios, generous margins |
| **Growing confidence** | Mid-game, mastery building | Increasing complexity with support |
| **Tense concentration** | Peak traffic moments | Time pressure, multiple demands |
| **Pride of achievement** | After successful complex scenario | High score, perfect execution |
| **Curiosity to improve** | Between attempts | "I can do better next time" feeling |

### 3.2 Flow State Optimization

To achieve flow (optimal engagement):

```
Challenge Level
     ▲
     │           ╱════════╗  ← Flow Channel
     │          ╱          ║
     │         ╱    ●      ║  ← Player Skill Growth
     │        ╱            ║
     │       ╱              ║
     │      ╱                ║
     │     ╱                  ║
     └────────────────────────────► Time
          Tutorial → Early → Mid → Late
```

**Balance mechanism:**
- **Too easy** = Boredom → Add traffic density, tighter schedules
- **Too hard** = Anxiety → Provide more warnings, automation assistance
- **Just right** = Flow → Progressive challenge matched to skill growth

### 3.3 Failure Handling Philosophy

**Principle:** Failure should teach, not punish unfairly.

| Failure Type | Response | Learning Opportunity |
|--------------|----------|---------------------|
| **Minor error** (late clearance) | Small penalty, continue playing | "Check flight strips more often" |
| **Moderate error** (separation warning) | Clear warning, opportunity to correct | "Monitor closing aircraft" |
| **Major error** (runway incursion) | Critical alert, possible go-around needed | "Verify runway clear before landing" |
| **Catastrophic** (collision) | Game over, show replay of what went wrong | Analyze decision chain that led to failure |

**Key rule:** Never let player fail due to unclear information or UI confusion. Always attribute failures to **player decisions**, not ambiguous feedback.

---

## 4. Control Sections & Responsibilities

### 4.1 Section Hierarchy (MVP → Full Game)

| Phase | Available Sections | Player Role |
|-------|-------------------|-------------|
| **MVP** | TOWER + GROUND combined | Single controller handles all phases |
| **Phase 6** | + DELIVERY | Add pre-departure clearance workflow |
| **Phase 7** | + DEPARTURE, APPROACH | Full five-section experience |

### 4.2 MVP: Combined Tower/Ground Controller

In MVP, player manages both ground and tower responsibilities:

**Ground Duties:**
- Pushback clearances from gates
- Taxi routing to runway holding points
- Ground congestion management
- Gate assignment for arriving aircraft

**Tower Duties:**
- Takeoff clearances
- Landing clearances
- Runway sequencing
- Go-around decisions

**Why combine?** Reduces cognitive load for beginners while still requiring attention to both domains. Players learn the full picture before specialization.

### 4.3 Future: Five-Section Specialization

| Section | Radio Callsign | Primary Responsibilities |
|---------|---------------|-------------------------|
| **DELIVERY** | "Osaka Delivery" | IFR clearance, route/altitude assignment |
| **GROUND** | "Osaka Ground" | Taxi routing, pushback, gate management |
| **TOWER** | "Osaka Tower" | Takeoff/landing clearances, runway ops |
| **DEPARTURE** | "Osaka Departure" | Climb vectors, handoff to center |
| **APPROACH** | "Osaka Approach" | Arrival sequencing, descent, approach clearance |

**Advanced mode:** Player switches between sections or monitors multiple simultaneously. Each section has its own flight strips, radio log, and command set.

---

## 5. Aircraft Operations

### 5.1 Departure Workflow (Player Perspective)

```
1. GATE PREPARATION
   ├─ Aircraft requests pushback
   ├─ Player: "Pushback approved, turn left"
   └─ Aircraft backs away from gate
   
2. TAXI TO RUNWAY
   ├─ Player: "Taxi to Runway 34R via A, B, hold short"
   ├─ Aircraft follows assigned taxiway route
   ├─ Player may reroute if congestion detected
   └─ Aircraft arrives at holding point
   
3. TAKEOFF CLEARANCE
   ├─ Player checks: Is runway clear? Previous aircraft airborne?
   ├─ Player: "Wind 270 at 10, Runway 34R, cleared for takeoff"
   ├─ Aircraft accelerates, rotates, climbs
   └─ Aircraft exits controlled airspace → scenario complete
   
4. POST-TAKEOFF (Future: DEPARTURE section)
   ├─ Climb to assigned altitude
   ├─ Follow SID or radar vectors
   └─ Handoff to area control
```

**Player decision points:**
- When to approve pushback (gate congestion?)
- Which taxiway route (avoid conflicts?)
- When runway is truly clear for takeoff
- Whether to delay departure for arriving traffic

### 5.2 Arrival Workflow (Player Perspective)

```
1. APPROACH ENTRY (Future: APPROACH section)
   ├─ Aircraft enters controlled airspace
   ├─ Player sequences with other arrivals
   ├─ Issues descent, speed adjustments
   └─ Clears for approach: "Cleared ILS Runway 34R"
   
2. FINAL APPROACH
   ├─ Aircraft on glide path, configured for landing
   ├─ Player monitors spacing behind preceding aircraft
   ├─ Decision: Stable approach → continue / Unstable → go-around
   └─ Player: "Wind 270 at 10, Runway 34R, cleared to land"
   
3. LANDING & ROLLOUT
   ├─ Aircraft touches down, decelerates
   ├─ Exits runway via exit taxiway
   └─ Reports "Vacated Runway 34R"
   
4. TAXI TO GATE
   ├─ Player: "Taxi to Gate 12 via C, D"
   ├─ Aircraft navigates to assigned gate
   └─ Scenario complete for this aircraft
```

**Player decision points:**
- Landing sequence order (who goes first?)
- Speed adjustment for spacing
- Go-around vs continue unstable approach
- Gate assignment after landing

### 5.3 Special Procedures

#### Go-Around Procedure
Triggered when:
- Approach becomes unstable (too fast, wrong configuration)
- Runway occupied by preceding aircraft
- Weather deteriorates below minimums
- Player proactively decides to abort

Execution:
1. Player issues: "[Callsign], go around"
2. Aircraft applies full power, climbs
3. Follows published missed approach procedure
4. Requests new clearance (re-approach or diversion)

**Scoring note:** Go-arounds for safety should NOT be heavily penalized. Only unnecessary go-arounds incur efficiency penalties.

#### Holding Pattern
Used when:
- Waiting for runway availability
- Spacing behind preceding aircraft
- Weather rerouting needed

Execution:
1. Player issues: "[Callsign], hold at [fix], expect further clearance [time]"
2. Aircraft enters racetrack pattern
3. Fuel burns at holding rate (monitor fuel state)
4. Released when conditions permit

---

## 6. Scoring System

### 6.1 Scoring Philosophy

**Principles:**
1. **Safety is paramount**: Collisions/violations dominate score
2. **Efficiency matters but secondary**: Delays cost points, but not as much as safety
3. **Appropriate caution rewarded**: Safe go-arounds don't tank your score
4. **Unnecessary caution penalized**: Excessive holds/detours reduce efficiency rating
5. **Learning over perfection**: Partial credit for correct intent

### 6.2 Score Components

| Category | Weight | Metrics |
|----------|--------|---------|
| **Safety** | 50% | Separation violations, runway incursions, collisions |
| **Punctuality** | 25% | Arrival/departure delays vs schedule |
| **Efficiency** | 15% | Route deviations, unnecessary holds, taxi time |
| **Procedure Compliance** | 10% | Correct phraseology, proper sequencing, clearance adherence |

### 6.3 Detailed Scoring Rules

#### Safety Events (Critical)
| Event | Penalty | Rationale |
|-------|---------|-----------|
| Collision | -500 (game over) | Catastrophic failure |
| Runway incursion | -200 | Serious safety breach |
| Separation violation (< 3 NM lateral) | -100 per incident | Loss of controlled separation |
| Near-miss warning ignored | -50 | Poor situational awareness |

#### Efficiency Events (Moderate)
| Event | Penalty | Rationale |
|-------|---------|-----------|
| Arrival delay > 5 min | -20 per aircraft | Schedule impact |
| Departure delay > 5 min | -20 per aircraft | Schedule impact |
| Unnecessary go-around | -30 | Wasted fuel/time (if avoidable) |
| Excessive holding (> 10 min total) | -1 per minute | Inefficient resource use |
| Route deviation > 5 NM | -10 per aircraft | Suboptimal routing |

#### Positive Events (Rewards)
| Event | Bonus | Rationale |
|-------|-------|-----------|
| On-time arrival (±2 min) | +10 per aircraft | Good planning |
| Efficient taxi (shortest viable route) | +5 per aircraft | Good routing decisions |
| Safe go-around when needed | 0 penalty | Safety prioritized correctly |
| Smooth traffic flow (no holds) | +50 bonus | Excellent overall management |

### 6.4 End-of-Scenario Summary

After completing a scenario, display:

```
╔════════════════════════════════════════════╗
║         SCENARIO COMPLETE: Rush Hour        ║
╠════════════════════════════════════════════╣
║ Overall Grade:              A (92/100)      ║
║                                             ║
║ SAFETY:                         ★★★★★ 95   ║
║   • Zero separation violations             ║
║   • Zero runway incursions                 ║
║                                             ║
║ PUNCTUALITY:                     ★★★★☆ 85   ║
║   • Average arrival delay: 3.2 min         ║
║   • Average departure delay: 4.1 min       ║
║   • On-time rate: 60%                      ║
║                                             ║
║ EFFICIENCY:                       ★★★☆☆ 75  ║
║   • Total holding time: 8 min              ║
║   • Route deviations: 2 aircraft           ║
║                                             ║
║ STATISTICS:                               ║
║   • Aircraft handled: 12                   ║
║   • Departures: 6 / Arrivals: 6            ║
║   • Go-arounds: 1 (safety-motivated)       ║
║   • Total scenario time: 22:34             ║
╠════════════════════════════════════════════╣
║ IMPROVEMENT SUGGESTIONS:                   ║
║ • Reduce departure delays by clearing      ║
║   aircraft sooner after landing            ║
║ • Consider alternative taxiways to avoid   ║
║   congestion on Bravo                     ║
╚════════════════════════════════════════════╝
```

---

## 7. Difficulty Progression

### 7.1 Difficulty Dimensions

Difficulty adjusts via these levers (NOT artificial speed increases):

| Lever | Easy | Medium | Hard | Expert |
|-------|------|--------|------|--------|
| **Traffic volume** | 5 aircraft | 10 aircraft | 15 aircraft | 20+ aircraft |
| **Time density** | Spread out | Moderate peaks | Concentrated rush | Overlapping peaks |
| **Automation assist** | Auto-clearances offered | Warnings only | Manual everything | Manual + no warnings |
| **Weather** | Clear skies | Occasional cloud | Wind effects | Adverse weather events |
| **Aircraft variety** | Single type | 2-3 types | Mixed heavy/mid | Full mix incl. difficult types |
| **Runway config** | Single runway | Single + crossing | Parallel ops | Complex geometry |

### 7.2 Scenario Tiers

| Tier | Name | Aircraft Count | Features | Target Player |
|------|------|----------------|----------|---------------|
| **Tutorial** | "First Shift" | 3 | Guided steps, generous time | Absolute beginner |
| **Novice** | "Morning Ops" | 5-6 | Basic arrivals/departures | Learning the ropes |
| **Intermediate** | "Rush Hour" | 10-12 | Peak traffic, sequencing challenges | Competent controller |
| **Advanced** | "Bad Weather" | 12-15 | Wind, reduced visibility, go-arounds | Experienced player |
| **Expert** | "Emergency" | 15+ | Equipment failure, medical emergency | Master controller |

### 7.3 Adaptive Difficulty (Future Feature)

Optional system that observes player performance and suggests appropriate next scenario:

```
If player completes Easy with grade A → Suggest Medium
If player struggles with Medium (grade C or below) → Offer easier variant or hints
If player excels at Hard → Unlock Expert scenarios
```

**Implementation:** Simple rule-based system, not ML. Transparent to player ("Based on your performance, we recommend...").

---

## 8. Tutorial Design

### 8.1 Tutorial Philosophy

**Organic tutorial approach** (from [Game Developer article](https://gamedeveloper.com/design/examining-organic-tutorials)):
- Teach mechanics through gameplay, not walls of text
- Present new concept in isolation first
- Gradually combine with previously learned concepts
- Test understanding through application, not quizzes

### 8.2 Tutorial Scenario: "First Shift"

**Objective:** Complete 3 departures and 2 arrivals safely

**Step-by-step progression:**

| Step | New Concept | Isolated Practice | Combined Application | Success Criteria |
|------|-------------|-------------------|---------------------|------------------|
| **1** | Selecting aircraft | Click on aircraft A320 at Gate 5 | — | Aircraft highlighted, details shown |
| **2** | Pushback clearance | Issue pushback to A320 | — | Aircraft moves from gate |
| **3** | Taxi routing | Assign taxiway route to holding point | — | Aircraft reaches holding point |
| **4** | Takeoff clearance | Check runway clear, issue clearance | Combine steps 1-4 | Aircraft takes off successfully |
| **5** | Arrival entry | Observe incoming aircraft on radar | — | Aircraft identified in flight strip |
| **6** | Landing clearance | Monitor spacing, issue landing clearance | Combine with step 4 (simultaneous dep/arr) | Aircraft lands safely |
| **7** | Post-landing taxi | Route to gate | Combine all previous | Aircraft reaches gate, scenario complete |

**Support features during tutorial:**
- Context-sensitive hints ("Click the aircraft to select it")
- Highlighted UI elements (pulsing glow on relevant buttons)
- Generous time margins (no pressure)
- Instant retry on failure (no punishment)
- Optional skip button for experienced players

### 8.3 Teaching Advanced Concepts (Post-Tutorial)

Introduce gradually through scenario design:

| Concept | Introduction Scenario | Method |
|---------|----------------------|--------|
| **Go-around** | "Unstable Approach" | Forced situation requiring go-around decision |
| **Holding patterns** | "Runway Closure" | Must hold aircraft while runway unavailable |
| **Weather effects** | "Windy Day" | Crosswind affects approach stability |
| **Multi-runway ops** | "Parallel Operations" | Two runways require coordination |
| **Full ATC sections** | "Five-Position Challenge" | Player manages DEL/GND/TWR/DEP/APP |

---

## 9. UI/UX Principles

### 9.1 Information Hierarchy

Display information in order of importance:

```
PRIMARY (Always visible, high contrast)
├─ Aircraft position on map
├─ Selected aircraft details
├─ Active warnings/alerts
└─ Current time/score

SECONDARY (Visible but lower priority)
├─ Flight strip list
├─ Radio log
├─ Available commands
└─ Runway status

TERTIARY (On-demand or contextual)
├─ Historical data
├─ Detailed aircraft specs
├─ Settings/options
└─ Help/documentation
```

### 9.2 Visual Design Principles

| Principle | Implementation |
|-----------|---------------|
| **Dark theme** | Reduces eye strain during long sessions, matches radar aesthetic |
| **High contrast** | Critical info uses bright colors on dark background |
| **Shape + color coding** | Never rely on color alone (accessibility) |
| **Minimal animation** | Avoid distracting motion; only animate important changes |
| **Consistent layout** | Same screen structure across all scenarios |
| **Readable typography** | Monospace font for data, sans-serif for labels |

### 9.3 Interaction Patterns

| Action | Input Method | Feedback |
|--------|--------------|----------|
| Select aircraft | Click on map or flight strip | Highlight + detail panel updates |
| Issue command | Button click or keyboard shortcut | Confirmation sound + radio message |
| Pan view | Drag mouse | Smooth camera movement |
| Zoom | Mouse wheel | Gradual scale change |
| Cancel selection | Right-click or ESC key | Deselect, return to neutral state |

### 9.4 Error Prevention Design

| Risk | Mitigation |
|------|------------|
| Accidental wrong command | Confirmation dialog for critical actions (go-around) |
| Unclear aircraft identity | Persistent labels + hover tooltips |
| Missed pending request | Flashing indicator on flight strip + audio cue |
| Runway conflict unclear | Color-coded runway occupancy overlay |
| Command rejected silently | Explicit rejection message with reason |

---

## 10. Content Roadmap

### 10.1 MVP Content (Phase 5)

| Asset | Quantity | Description |
|-------|----------|-------------|
| **Airports** | 1 | Fictional "Sakura International" (single runway) |
| **Aircraft types** | 3 | Narrow-body (A320-like), Wide-body (B777-like), Regional (E190-like) |
| **Scenarios** | 3 | Tutorial, Morning Ops, Rush Hour |
| **Airlines** | 4 | Fictional carriers with distinct callsigns |
| **Radio phrases** | ~50 | Standard takeoff/landing/taxi/go-around communications |

### 10.2 Phase 6 Content (Real Airport)

| Asset | Quantity | Description |
|-------|----------|-------------|
| **Airports** | +1 | Osaka International (RJOO/Itami) - real layout |
| **Runways** | 2 | Parallel runways 34L/34R (hypothetical config for gameplay) |
| **Aircraft types** | +2 | Add B767, A350 |
| **Scenarios** | +3 | Itami-specific scenarios based on real traffic patterns |

### 10.3 Phase 7+ Content (Full ATC)

| Asset | Quantity | Description |
|-------|----------|-------------|
| **Control sections** | 5 | DELIVERY, GROUND, TOWER, DEPARTURE, APPROACH fully implemented |
| **Aircraft types** | +5 | Total 10 types with distinct performance characteristics |
| **Scenarios** | +10 | Diverse challenges: weather, emergencies, high traffic |
| **Special events** | 5 | VIP movement, medical emergency, runway closure, etc. |

### 10.4 Long-Term Vision (Phase 8+)

- Scenario editor for user-created content
- Community scenario sharing platform
- Career mode with progression system
- Additional airports (Haneda, Narita, Kansai, Fukuoka, New Chitose)
- International destinations (regional/international routes)
- Multiplayer cooperative/competitive modes

---

## Appendix A: Radio Phraseology Reference

### Standard Commands (English Aviation English)

| Command | Phraseology |
|---------|-------------|
| Pushback | "[Callsign], pushback approved" |
| Taxi | "[Callsign], taxi to Runway [XX] via [taxiways]" |
| Hold Short | "[Callsign], hold short of Runway [XX]" |
| Takeoff | "[Callsign], wind [XXX] at [XX] knots, Runway [XX], cleared for takeoff" |
| Landing | "[Callsign], wind [XXX] at [XX] knots, Runway [XX], cleared to land" |
| Go-Around | "[Callsign], go around" |
| Heading | "[Callsign], fly heading [XXX] degrees" |
| Altitude | "[Callsign], climb/descend and maintain [XXXX] feet" |
| Speed | "[Callsign], reduce/increase speed to [XXX] knots" |

### Pilot Readbacks

Pilots repeat back critical clearances:
- "Cleared for takeoff, Runway 34R" ✓ Correct readback
- "Waiting for takeoff clearance" ✗ Incorrect (should confirm)

This adds realism and teaches proper phraseology.

---

## Appendix B: Accessibility Considerations

| Feature | Implementation |
|---------|---------------|
| **Color blindness** | All status indicators use shape + text, not color alone |
| **Keyboard shortcuts** | All commands accessible without mouse |
| **Text scaling** | UI adapts to browser zoom levels up to 200% |
| **Audio cues** | Important events have distinct sounds (configurable) |
| **High contrast mode** | Optional enhanced contrast for visibility |

---

**Document Status:** ✅ Draft Complete - Ready for Stakeholder Review  
**Next Action:** Approve game design direction before detailed specification work