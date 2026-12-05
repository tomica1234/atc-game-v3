# Radio Communication Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Radio System Philosophy](#1-radio-system-philosophy)
2. [Communication Protocols](#2-communication-protocols)
3. [ICAO Phraseology Standards](#3-icao-phraseology-standards)
4. [Pilot Readback Simulation](#4-pilot-readback-simulation)
5. [Audio Integration](#5-audio-integration)
6. [Radio Log UI](#6-radio-log-ui)
7. [Future Enhancements](#7-future-enhancements)

---

## 1. Radio System Philosophy

### 1.1 Core Principles

| Principle | Description | Rationale |
|-----------|-------------|-----------|
| **Authentic but Accessible** | Use real ICAO phraseology, simplify complex procedures | Educational value without overwhelming beginners |
| **Text-First Design** | All communications displayed as text, audio is enhancement | Ensures accessibility, works without sound |
| **Readback Realism** | Pilots repeat critical clearances | Teaches proper procedure, adds realism |
| **Bilingual Support** | Japanese UI, English aviation radio | Target audience learns aviation English naturally |

### 1.2 What We Simulate vs Abstract

| Aspect | Simulated Level | Abstraction |
|--------|----------------|-------------|
| **Message content** | Full ICAO standard phraseology | No garbled transmission, static noise |
| **Timing** | Realistic delays between request/response | No simultaneous transmissions blocking each other |
| **Voice quality** | Web Speech API (varies by platform) | Fallback to text-only if unavailable |
| **Frequency management** | Single frequency per section | No tuning, switching, or interference |

---

## 2. Communication Protocols

### 2.1 Message Types

```typescript
type RadioMessageType =
  | 'CONTROLLER_INSTRUCTION'    // Controller issuing clearance/instruction
  | 'PILOT_REQUEST'             // Pilot requesting something
  | 'PILOT_READBACK'            // Pilot repeating clearance
  | 'PILOT_REPORT'              // Pilot reporting position/status
  | 'INTERNAL_COORDINATION'     // Between controllers (future)
  | 'AUTOMATED_ANNOUNCEMENT';   // ATIS, weather updates

interface RadioMessage {
  id: string;
  timestamp: number;            // Simulation time
  
  type: RadioMessageType;
  
  from: string;                 // Callsign or position name
  to: string;                   // Callsign or position name
  
  text: string;                 // Message content (English phraseology)
  textJa?: string;              // Japanese translation (for UI help)
  
  priority: 'NORMAL' | 'URGENT' | 'EMERGENCY';
  
  aircraftId?: AircraftId;     // Related aircraft (if applicable)
  
  acknowledged: boolean;        // Has player acknowledged this message?
}
```

### 2.2 Communication Flow Patterns

#### Standard Clearance Issuance
```
1. Pilot requests: "Tokyo Ground, JAL123 requesting taxi to Runway 34R"
2. Controller issues: "JAL123, taxi to Runway 34R holding point via A, B, H"
3. Pilot readback: "JAL123, taxi to Runway 34R holding point via A, B, H"
4. Controller acknowledges: "JAL123, read back correct"
```

#### Emergency Communication
```
1. Pilot declares: "Mayday Mayday Mayday, JAL123 engine failure"
2. Controller responds immediately: "JAL123 Tokyo Tower, roger, proceed straight ahead..."
3. Priority handling overrides normal queue
```

#### Routine Report
```
1. Pilot reports: "JAL123 vacated Runway 34R"
2. Controller acknowledges: "JAL123, roger"
```

### 2.3 Message Queue Management

Messages are queued and delivered in order, with priority handling:

```typescript
class RadioMessageQueue {
  private queue: RadioMessage[] = [];
  
  enqueue(message: RadioMessage): void {
    // Insert based on priority
    if (message.priority === 'EMERGENCY') {
      this.queue.unshift(message); // Highest priority
    } else if (message.priority === 'URGENT') {
      // Insert after emergencies but before normal
      const insertIndex = this.queue.findIndex(m => m.priority === 'NORMAL');
      this.queue.splice(insertIndex >= 0 ? insertIndex : this.queue.length, 0, message);
    } else {
      this.queue.push(message); // Normal priority, append to end
    }
    
    this.eventBus.emit({ type: 'RADIO_MESSAGE_QUEUED', message });
  }
  
  dequeue(): RadioMessage | null {
    return this.queue.shift() || null;
  }
  
  getPendingCount(): number {
    return this.queue.length;
  }
}
```

---

## 3. ICAO Phraseology Standards

### 3.1 Standard Command Phrases

All controller instructions follow ICAO standard phraseology:

| Command | Phraseology Template | Example |
|---------|---------------------|---------|
| **Pushback** | "[Callsign], pushback approved, turn [LEFT/RIGHT]" | "JAL123, pushback approved, turn left" |
| **Taxi** | "[Callsign], taxi to [destination] via [taxiways]" | "JAL123, taxi to Runway 34R holding point via Alpha, Bravo, Hotel" |
| **Hold Short** | "[Callsign], hold short of Runway [XX]" | "JAL123, hold short of Runway 34R" |
| **Takeoff** | "[Callsign], wind [DDD] at [SS] knots, Runway [XX], cleared for takeoff" | "JAL123, wind 270 at 10 knots, Runway 34R, cleared for takeoff" |
| **Landing** | "[Callsign], wind [DDD] at [SS] knots, Runway [XX], cleared to land" | "ANA456, wind 270 at 10 knots, Runway 34R, cleared to land" |
| **Go-Around** | "[Callsign], go around" | "JAL789, go around" |
| **Heading** | "[Callsign], fly heading [XXX] degrees" | "JAL123, fly heading 270 degrees" |
| **Altitude** | "[Callsign], climb/descend and maintain [XXXX] feet" | "JAL123, climb and maintain 5000 feet" |
| **Speed** | "[Callsign], reduce/increase speed to [XXX] knots" | "JAL123, reduce speed to 250 knots" |

### 3.2 Pilot Request Phrases

Pilots use standard request formats:

| Request | Phraseology | Example |
|---------|-------------|---------|
| **Pushback request** | "[Position], [Callsign] requesting pushback" | "Tokyo Ground, JAL123 requesting pushback" |
| **Taxi request** | "[Position], [Callsign] requesting taxi to [destination]" | "Tokyo Ground, JAL123 requesting taxi to Runway 34R" |
| **Takeoff ready** | "[Callsign] ready for departure" | "JAL123 ready for departure" |
| **Information request** | "[Position], request [information]" | "Tokyo Tower, request landing clearance" |

### 3.3 Position Callsigns

Use realistic position callsigns:

| Position | Callsign Format | Example |
|----------|----------------|---------|
| **Delivery** | "[Airport] Delivery" | "Osaka Delivery" |
| **Ground** | "[Airport] Ground" | "Osaka Ground" |
| **Tower** | "[Airport] Tower" | "Osaka Tower" |
| **Departure** | "[Airport] Departure" | "Osaka Departure" |
| **Approach** | "[Airport] Approach" | "Osaka Approach" |

---

## 4. Pilot Readback Simulation

### 4.1 Readback Requirements

Pilots must read back certain critical clearances:

| Clearance Type | Readback Required? | Timeout |
|----------------|-------------------|---------|
| **Takeoff clearance** | ✅ Yes | 5 seconds |
| **Landing clearance** | ✅ Yes | 5 seconds |
| **Taxi clearance** | ⚠️ Optional (MVP: skip) | N/A |
| **Pushback clearance** | ❌ No | N/A |
| **Heading/altitude/speed** | ⚠️ Optional (MVP: skip) | N/A |

**MVP Decision:** Only require readback for takeoff and landing clearances. Other commands execute immediately without readback simulation.

### 4.2 Readback Implementation

```typescript
class ReadbackSimulator {
  private pendingReadbacks: Map<AircraftId, PendingReadback> = new Map();
  
  expectReadback(aircraftId: AircraftId, clearance: Clearance): void {
    const readbackText = this.generateReadbackText(clearance);
    
    this.pendingReadbacks.set(aircraftId, {
      expectedText: readbackText,
      issuedAt: this.clock.getTime(),
      timeoutSeconds: 5,
    });
    
    // Schedule timeout check
    setTimeout(() => this.checkReadbackTimeout(aircraftId), 5000);
  }
  
  processPilotResponse(aircraftId: AircraftId, responseText: string): ReadbackResult {
    const pending = this.pendingReadbacks.get(aircraftId);
    if (!pending) {
      return { correct: true, note: 'No readback expected' };
    }
    
    // Compare response to expected (fuzzy matching for minor variations)
    const isCorrect = fuzzyMatch(responseText, pending.expectedText);
    
    if (isCorrect) {
      this.pendingReadbacks.delete(aircraftId);
      return { correct: true };
    } else {
      // Incorrect readback → controller repeats instruction
      this.emit({
        type: 'RADIO_MESSAGE',
        from: 'CONTROLLER',
        to: getAircraft(aircraftId).callsign,
        text: `${getAircraft(aircraftId).callsign}, say again`,
        priority: 'NORMAL',
      });
      
      return { correct: false, reason: 'Readback incorrect or incomplete' };
    }
  }
  
  private checkReadbackTimeout(aircraftId: AircraftId): void {
    const pending = this.pendingReadbacks.get(aircraftId);
    if (!pending) return;
    
    const elapsed = this.clock.getTime() - pending.issuedAt;
    if (elapsed > pending.timeoutSeconds) {
      // No readback received → controller repeats
      this.emit({
        type: 'RADIO_MESSAGE',
        from: 'CONTROLLER',
        to: getAircraft(aircraftId).callsign,
        text: `${getAircraft(aircraftId).callsign}, confirm cleared for [clearance type]`,
        priority: 'NORMAL',
      });
      
      this.pendingReadbacks.delete(aircraftId);
    }
  }
}

function fuzzyMatch(actual: string, expected: string): boolean {
  // Normalize both strings (lowercase, remove punctuation)
  const normalize = (s: string) => s.toLowerCase().replace(/[^\w\s]/g, '');
  
  const actualNorm = normalize(actual);
  const expectedNorm = normalize(expected);
  
  // Check if key elements present (callsign, runway, clearance type)
  const keywords = expectedNorm.split(/\s+/).filter(w => w.length > 3);
  const matchCount = keywords.filter(kw => actualNorm.includes(kw)).length;
  
  return matchCount / keywords.length >= 0.7; // 70% keyword match threshold
}
```

### 4.3 Readback Timing

Simulate realistic delay between instruction and readback:

```typescript
function simulateReadbackDelay(): number {
  // Random delay between 1-3 seconds (realistic pilot response time)
  return 1 + Math.random() * 2;
}

// Usage after issuing clearance:
const delay = simulateReadbackDelay();
setTimeout(() => {
  emitPilotReadback(aircraftId, clearanceText);
}, delay * 1000);
```

---

## 5. Audio Integration

### 5.1 Web Speech API Wrapper

```typescript
class RadioAudioSystem {
  private synthesis: SpeechSynthesis | null = null;
  private enabled: boolean = true;
  private voice: SpeechSynthesisVoice | null = null;
  
  constructor() {
    if ('speechSynthesis' in window) {
      this.synthesis = window.speechSynthesis;
      
      // Wait for voices to load
      this.synthesis.onvoiceschanged = () => {
        this.selectBestVoice();
      };
    }
  }
  
  private selectBestVoice(): void {
    if (!this.synthesis) return;
    
    const voices = this.synthesis.getVoices();
    
    // Prefer English voices (US or UK)
    const englishVoices = voices.filter(v => v.lang.startsWith('en'));
    
    if (englishVoices.length > 0) {
      // Prefer neural/natural voices if available
      const naturalVoice = englishVoices.find(v => 
        v.name.includes('Natural') || v.name.includes('Neural')
      );
      
      this.voice = naturalVoice || englishVoices[0];
    } else {
      console.warn('No English voices available, audio disabled');
      this.enabled = false;
    }
  }
  
  speak(message: RadioMessage): void {
    // Always log to text UI first (guaranteed delivery)
    this.logToTextUI(message);
    
    // Then attempt speech if enabled and available
    if (!this.enabled || !this.synthesis || !this.voice) return;
    
    const utterance = new SpeechSynthesisUtterance(message.text);
    utterance.lang = 'en-US';
    utterance.rate = 1.0;   // Normal speed
    utterance.pitch = 1.0;  // Neutral pitch
    utterance.volume = 0.8; // Slightly reduced volume
    
    utterance.voice = this.voice;
    
    this.synthesis.speak(utterance);
  }
  
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    
    if (!enabled && this.synthesis) {
      this.synthesis.cancel(); // Stop any ongoing speech
    }
  }
}
```

### 5.2 Audio Quality Considerations

| Platform | Voice Quality | Notes |
|----------|--------------|-------|
| **macOS Safari** | Excellent | Neural voices available, natural sounding |
| **Windows Chrome/Edge** | Good | Neural voices on Win11, robotic on older versions |
| **Linux Chrome** | Poor | espeak-based, very robotic |
| **iOS Safari** | Good | Limited voice selection |

**Fallback strategy:** If audio quality is poor or unavailable, game remains fully playable with text-only mode.

### 5.3 User Preferences

```typescript
interface AudioPreferences {
  enabled: boolean;           // Master toggle
  volume: number;             // 0.0 to 1.0
  voiceSelection?: string;    // Specific voice name (optional)
  readbackAudio: boolean;     // Speak pilot readbacks too?
}

// Settings UI component
function AudioSettingsPanel() {
  const [prefs, setPrefs] = useAudioPreferences();
  
  return (
    <div>
      <label>
        <input 
          type="checkbox" 
          checked={prefs.enabled}
          onChange={(e) => setPrefs({ ...prefs, enabled: e.target.checked })}
        />
        Enable Radio Audio
      </label>
      
      <label>
        Volume: {Math.round(prefs.volume * 100)}%
        <input 
          type="range" 
          min="0" 
          max="1" 
          step="0.1"
          value={prefs.volume}
          onChange={(e) => setPrefs({ ...prefs, volume: parseFloat(e.target.value) })}
        />
      </label>
      
      <p className="help-text">
        Note: Audio quality varies by browser and operating system. 
        Text communications are always displayed regardless of audio settings.
      </p>
    </div>
  );
}
```

---

## 6. Radio Log UI

### 6.1 Display Format

```
┌─────────────────────────────────────────────────────────┐
│ RADIO LOG                                    [🔊] [⚙️]  │
├─────────────────────────────────────────────────────────┤
│ 14:32:15  TOWER → JAL123                                │
│           "JAL123, wind 270 at 10 knots, Runway 34R,   │
│            cleared for takeoff"                         │
│                                                         │
│ 14:32:17  JAL123 → TOWER (readback)                    │
│           "Cleared for takeoff, Runway 34R" ✓          │
│                                                         │
│ 14:33:42  GROUND → ANA456                              │
│           "ANA456, taxi to Gate 12 via C, D"           │
│                                                         │
│ 14:34:05  ⚠️ WARNING: Separation decreasing            │
│           JAL123 / ANA789 (2.8 NM)                     │
└─────────────────────────────────────────────────────────┘
```

### 6.2 Visual Indicators

| Indicator | Meaning | Color |
|-----------|---------|-------|
| ✓ | Correct readback received | Green |
| ✗ | Incorrect/missing readback | Red |
| ⚠️ | Warning message | Yellow |
| 🚨 | Emergency/critical | Red flashing |
| 🔵 | Informational | Blue |

### 6.3 Filtering and Search

Allow players to filter radio log:

```typescript
interface RadioLogFilters {
  aircraftId?: AircraftId;       // Show only messages for specific aircraft
  messageType?: RadioMessageType; // Filter by type
  timeRange?: [number, number];   // Time window
  searchText?: string;            // Keyword search
}

function filterRadioMessages(
  messages: RadioMessage[], 
  filters: RadioLogFilters
): RadioMessage[] {
  return messages.filter(msg => {
    if (filters.aircraftId && msg.aircraftId !== filters.aircraftId) return false;
    if (filters.messageType && msg.type !== filters.messageType) return false;
    if (filters.timeRange) {
      const [start, end] = filters.timeRange;
      if (msg.timestamp < start || msg.timestamp > end) return false;
    }
    if (filters.searchText && !msg.text.toLowerCase().includes(filters.searchText.toLowerCase())) {
      return false;
    }
    return true;
  });
}
```

---

## 7. Future Enhancements

### 7.1 Planned Features (Phase 6+)

| Feature | Description | Complexity |
|---------|-------------|------------|
| **Multiple frequencies** | Separate channels for DEL/GND/TWR/DEP/APP | Medium |
| **Frequency tuning** | Player must select correct frequency before communicating | High |
| **Radio interference** | Static, readability issues in bad weather | Medium |
| **Pre-recorded audio** | Human-recorded phrases for key commands | High (recording effort) |
| **Voice recognition** | Player speaks commands, system recognizes | Very High |

### 7.2 Pre-Recorded Audio Strategy (Future)

For higher quality than Web Speech API:

```typescript
// Record key phrases in advance
const PRE_RECORDED_PHRASES = {
  takeoffClearance: [
    'cleared for takeoff',
    'wind {wind} at {speed} knots, runway {runway}, cleared for takeoff',
  ],
  landingClearance: [
    'cleared to land',
    'wind {wind} at {speed} knots, runway {runway}, cleared to land',
  ],
  // ... more phrases
};

// Fallback chain:
// 1. Try pre-recorded audio (if available)
// 2. Fall back to Web Speech API
// 3. Fall back to text-only
```

**Trade-offs:**
- ✅ Consistent high quality across platforms
- ✅ Offline capable
- ❌ Storage space (estimated 5-10 MB for comprehensive coverage)
- ❌ Recording effort (requires native speaker or TTS service)

---

## Appendix A: Radio Communication Testing

### Unit Tests for Phraseology Generation

```typescript
describe('Radio phraseology generation', () => {
  it('generates correct takeoff clearance phrase', () => {
    const clearance: Clearance = {
      type: 'TAKEOFF',
      runway: 'RWY34R',
      issuedAt: 100,
    };
    
    const wind = { direction: degrees(270), speed: knots(10) };
    const callsign = 'JAL123';
    
    const phrase = generateTakeoffClearancePhrase(callsign, clearance, wind);
    
    expect(phrase).toBe('JAL123, wind 270 at 10 knots, Runway 34R, cleared for takeoff');
  });
});
```

### Integration Tests for Readback Flow

```typescript
describe('Pilot readback simulation', () => {
  it('accepts correct readback within timeout', async () => {
    const simulator = new ReadbackSimulator();
    
    simulator.expectReadback('AC001', { type: 'TAKEOFF', runway: 'RWY34R' });
    
    // Simulate pilot readback after 2 seconds
    await delay(2000);
    const result = simulator.processPilotResponse('AC001', 'Cleared for takeoff Runway 34R');
    
    expect(result.correct).toBe(true);
  });
  
  it('flags incorrect readback', () => {
    const simulator = new ReadbackSimulator();
    
    simulator.expectReadback('AC001', { type: 'TAKEOFF', runway: 'RWY34R' });
    
    const result = simulator.processPilotResponse('AC001', 'Roger');
    
    expect(result.correct).toBe(false);
  });
});
```

---

## Appendix B: Accessibility Considerations

| Feature | Implementation |
|---------|---------------|
| **Text alternatives** | All audio messages displayed as text |
| **High contrast mode** | Radio log text adapts to user's theme preferences |
| **Keyboard navigation** | Radio log scrollable via keyboard arrows |
| **Screen reader support** | ARIA labels on radio log entries |
| **Configurable speed** | Text display speed adjustable for reading comfort |

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement radio system in Phase 5, validate through E2E tests and user testing