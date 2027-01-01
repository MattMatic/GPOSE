// GPOS Adjustment Tool - main word list
// github.com/MattMatic
// 2026-02

import { HarfBuzzShaping, jsonToSvg } from './hbshaping.mjs';
import { FontForceField, FORCEFIELD_QUALITY } from './fontforcefield.mjs';
import { lcsWithGapConstraints } from './lcsgap.mjs';

// Unicode Default_Ignorable codepoints that HarfBuzz skips in GPOS matching.
// Source: Unicode DerivedCoreProperties.txt, filtered to characters that
// HarfBuzz actually skips during GSUB/GPOS lookup matching.
const DEFAULT_IGNORABLE_CODEPOINTS = new Set([
  0x200C, // ZERO WIDTH NON-JOINER
  0x200D, // ZERO WIDTH JOINER
  0x034F, // COMBINING GRAPHEME JOINER
  0x00AD, // SOFT HYPHEN
  0x200B, // ZERO WIDTH SPACE
  0x200E, // LEFT-TO-RIGHT MARK
  0x200F, // RIGHT-TO-LEFT MARK
  0xFEFF, // ZERO WIDTH NO-BREAK SPACE (BOM)
  0x2060, // WORD JOINER
  0x2061, // FUNCTION APPLICATION
  0x2062, // INVISIBLE TIMES
  0x2063, // INVISIBLE SEPARATOR
  0x2064, // INVISIBLE PLUS
]);

class WordListEntry {
  constructor(word) {
    this.w = word;
    //this.hb = [];
    //this.ev = [];
    //this.delta = [];
  }
  shape(wordlist, gposGids) {
    let needTrace = false;
    for (const ch of this.w) {
      if (DEFAULT_IGNORABLE_CODEPOINTS.has(ch.codePointAt(0))) needTrace = true;
    }
    if (!needTrace) gposGids = false; // No need to do this trace!
    const options = {
      traceKeep: gposGids,
      traceAttachments: true,
      traceStack: false,
    }
    wordlist.hbs.setDirection(this.direction);
    this.hb = wordlist.hbs.trace(this.w, options);    
    this.ev = null;
    this.clearDelta();
    wordlist.hbs.clearDirection();
    if (gposGids) {
      const gposStart = this.hb.gpos_point;
      if (typeof gposStart === 'number') {
        const ge = this.hb.trace[gposStart].t;
        const geLen = ge.length;
        if (this.hb.rtl) {
          for (let i=0; i<geLen; i++) {
            this.hb[geLen-i-1].gP = ge[i].g;  // GPOS glyph ID (which could be different from .g)
          }          
        } else {
          for (let i=0; i<geLen; i++) {
            this.hb[i].gP = ge[i].g;
          }          
        }
      }
      delete this.hb.trace;
      delete this.hb.gpos_point;
      delete this.hb.gsub_point;    
    }
    return this;
  }
  clearDirection() {
    delete this.direction;
  }
  setDirection(direction) {
    if (typeof direction !== 'string') {
      this.clearDirection();
    } else {
      this.direction = direction;
    }
  }
  getDirection() {
    if ((typeof this.direction === 'string') && (this.direction.length > 0))
      return this.direction;
    return undefined;
  }
  evaluate(wordlist, options={}) {
    if (!this.hb) return this;
    const hb = wordlist.hbs.applyDeltaArray(this.hb, this.delta);
    this.ev = wordlist.fff.evaluate(hb, options);
    this.note = wordlist.fff.evaluationToNote(this.ev, options);
    return this;
  }
  clearEdits() {
    this.delta.forEach(e=>{
      e.edited = false;
    });
  }
  hasEdits() {
    for (let i=0; i<this.delta; i++) {
      if (this.delta[i].edited) return true;
    }
    return false;
  }
  getGlyphPattern(wordlist) {
    //const note = wordlist.fff.evaluationToNote(this.ev, {includeIcons:false, forceLTR:true});
    let note = '';
    for (let i=0; i<this.ev.hb.length; i++) {
      const e = this.ev.hb[i];
      const d = this.delta[i];
      if ((d.ax || d.dx || d.dy) && d.edited) note += '*'; // CHANGE
      note += wordlist.hbs.getGlyphName(e.g) + ' ';
    }
    return note.trim();
  }
  shapeAndEvaluate(wordlist, options={}) {
    this.shape(wordlist);
    this.evaluate(wordlist, options);
  }
  clearDelta() {
    this.delta = [];
    this.hb.forEach(e=>{
      this.delta.push({});
    });
  }
  updateDelta(gidx, idName, value) {
    if (gidx >= this.delta.length)
      throw new Error(`${gidx} does not apply to length ${this.delta.length}`);
    const de = this.delta[gidx];
    value = parseInt(value);
    if (isNaN(value)) {
      de[idName] = null;
      de.edited = false;
      return false;
    } else {
      de[idName] = value;
      de.edited = true;
      return true;
    }
  }
  getDelta(gidx, idName) {
    const de = this.delta[gidx];
    if (!de) return;
    return de[idName];
  }
  hasDelta() {
    return this.delta && (this.delta.length > 0) && (this.delta.find(e=>(!isNaN(e.dx) || !isNaN(e.dy) || !isNaN(e.ax))));
  }
  hasDeltaAt(gidx) {
    if (!this.delta || (gidx >= this.delta.length)) return false;
    const e = this.delta[gidx];
    return (!isNaN(e.dx) || !isNaN(e.dy) || !isNaN(e.ax) || !isNaN(e.ay));
  }
  getQuality() {
    return this?.ev?.quality;
  }
  getQualityString() {
    const qs = ['ok', 'maybe', 'kern', 'near', 'glyph'];
    return qs[this.getQuality()];
  }
  getWord() {
    return this.w;
  }
  toSVG(wordlist, options={}) {
    let sh;
    sh = wordlist.hbs.applyDeltaArray(this.hb, this.delta);
    options.delta = this.delta;
    return wordlist.fff.toSVG(sh, options);
  }
  toSVGBefore(wordlist, optionsSVG={}, optionsEvaluate={}) {
    const hb = this.hb;
    const ev = wordlist.fff.evaluate(hb, optionsEvaluate);
    const note = wordlist.fff.evaluationToNote(ev, optionsEvaluate);

    return {
      svg: wordlist.fff.toSVG(hb, optionsSVG),
      ev: ev,
      note: note,
    }
  }
  saveDelta() {
    const da = [];
    this.delta.forEach(de=>{
      const nde = {};
      if (typeof de.dx === 'number') nde.dx = de.dx;
      if (typeof de.dy === 'number') nde.dy = de.dy;
      if (typeof de.ax === 'number') nde.ax = de.ax;
      da.push(nde);
    });
    return da;
  }
  restoreDelta(da) {
    this.clearDelta();
    for (let i=0; i<da.length; i++) {
      const nde = {};
      const de = da[i];
      if (typeof de.dx === 'number') nde.dx = de.dx;
      if (typeof de.dy === 'number') nde.dy = de.dy;
      if (typeof de.ax === 'number') nde.ax = de.ax;
      this.delta[i] = nde;
    }
  }
}

class WordList {
  constructor(harfBuzzShaping, forceField) {
    this.hbs = harfBuzzShaping;
    this.fff = forceField;
    this.list = [];
    this.map = new Map();
    this.deltaChoices = new Map();
    this.filtered = {
      all: [],
      collision: [],
      near: [],
      kerning: [],
      maybe: [],
      edited: [],
      pattern: [],
    };
    this.currentIndex = 0;
    this.currentEntry = null;
  }
  destroy () {
    // Nothing (yet)
  }
  findWord(word) {
    //return this.list.find(e=>e.w == word);
    return this.map.get(word);
  }
  addWord(word) {
    if (!this.findWord(word)) {
      const entry = new WordListEntry(word);
      entry._index = this.list.length; // cached for O(1) find() - this.list is append-only, so stable forever
      this.list.push(entry);
      this.map.set(word, entry);
      return true;
    }
    return false;
  }
  addWords(words) {
    words.forEach(w=> {
      this.addWord(w);
    });
  }
  length() { return this.list.length; }
  /*
   * Remove words for good (with their deltas). Everything that refers to a word by
   * position must be remapped with the returned function: old index -> new index,
   * or -1 for a removed word. The Pattern List, filtered lists and current position
   * are handled here. Returns null if nothing was removed; the list is never emptied.
   */
  removeWords(indices) {
    const drop = new Set(indices.filter(i => this.list[i]));
    if ((drop.size === 0) || (drop.size >= this.list.length)) return null;
    this.leavingCurrentEntry();

    const newIndex = [];
    const kept = [];
    this.list.forEach((entry, i) => {
      if (drop.has(i)) {
        newIndex[i] = -1;
        this.map.delete(entry.w);
      } else {
        newIndex[i] = kept.length;
        entry._index = kept.length;
        kept.push(entry);
      }
    });
    const remap = (i) => newIndex[i] ?? -1;

    // Stay on the current word, or else land on the next one that survives
    const current = this.currentIndex;
    let survivorsBefore = 0;
    for (let i=0; i<current; i++) if (!drop.has(i)) survivorsBefore++;
    this.currentIndex = Math.min(survivorsBefore, kept.length - 1);

    this.list = kept;
    this.filtered.pattern = this.filtered.pattern.map(remap).filter(i => i >= 0);
    this.buildStatistics(); // rebuilds all, collision, near, kerning, maybe and edited
    return remap;
  }
  get(index) {
    return this.list[index];
  }
  find(word) {
    const e = this.map.get(word);
    return e ? e._index : -1;
  }
  shape(index, gposGids) {
    return this.list[index].shape(this, gposGids);
  }
  evaluate(index, options={}) {
    return this.list[index].evaluate(this, options);
  }
  /*
   * Create sets of adjustment values for each glyph ID
   */
  buildDeltaChoices() {
    this.list.forEach(we=>{
      const delta = we.delta;
      const hb = we.hb;
      const ev = we.ev;
      const evhb = ev.hb;
      if (delta) {
        for (let gi=0; gi<evhb.length; gi++) {
          const e = evhb[gi];
          const de = delta[gi];
          let dc = this.deltaChoices.get(e.g);
          if (!dc) {
            dc = {
              ax: new Set(),
              dx: new Set(),
              dy: new Set(),
            }
            this.deltaChoices.set(e.g, dc);
          }
          if (de.ax) dc.ax.add(de.ax);
          if (de.dx) dc.dx.add(de.dx);
          if (de.dy) dc.dy.add(de.dy);
        }
      }
    });
  }
  getDeltaChoice(gid, idName) {
    const dc = this.deltaChoices.get(gid);
    if (!dc) return;
    const dci = dc[idName];
    if (!dci) return;
    const da = Array.from(dci);
    da.sort((a,b) => a-b);
    return da; //dc[idName];
  }
  /*
   * Return whether there are choices for this GID and 'ax'/'dx'/'dy'
   */
  hasDeltaChoices(gid, idName) {
    const dci = this.getDeltaChoice(gid, idName);
    if (!dci) return false;
    return dci.length > 0;
  }
  /*
   * Build filtered tables of indexes, and return the counts
   */
  buildStatistics() {
    const f = this.filtered;
    f.collision.length = 0;
    f.near.length = 0;
    f.kerning.length = 0;
    f.maybe.length = 0;
    f.edited.length = 0;
    f.all.length = 0;
    const max = this.list.length;
    for (let idx=0; idx<max; idx++) {
      const we = this.list[idx];
      f.all.push(idx);
      switch (we.getQuality()) {
        case FORCEFIELD_QUALITY.COLLISION_GLYPH :
          f.collision.push(idx);
          break;
        case FORCEFIELD_QUALITY.COLLISION_NEAR:
          f.near.push(idx);
          break;
        case FORCEFIELD_QUALITY.KERNING:
          f.kerning.push(idx);
          break;
        case FORCEFIELD_QUALITY.MAYBE:
          f.maybe.push(idx);
          break;
      }
      if (we.hasDelta())
        f.edited.push(idx);
    }
    return this.getStatistics();
  }
  getStatistics() {
    const f = this.filtered;
    return {
      total:      this.list.length,
      collision:  f.collision.length,
      near:       f.near.length,
      kerning:    f.kerning.length,
      maybe:      f.maybe.length,
      edited:     f.edited.length,
      pattern:    f.pattern.length,
    }    
  }
  /*
   * Create the delta array for JSON5 + saving
   *
   * @param {object}  options
   * @param {boolean} options.stripFinalGlyphAx - drop `ax` on the LAST glyph
   *   in visual order (we.delta.length - 1) for every word. That glyph's own
   *   advance only affects what comes after the word (next word / line end),
   *   never any glyph within it, so a human edit that set it there reflects
   *   no real GPOS correction. The GPOS Pattern Miner already strips this
   *   same value on import for RTL words specifically (io/zip-reader.mjs's
   *   RTL remap deletes ax at its own lexically-first position, which is
   *   this same visual-last glyph) - stripping it here too, for both
   *   directions, keeps a ZIP export from carrying a value nothing downstream
   *   ever uses, so it stops showing up as a spurious diff in comparisons.
   */
  // indices:      only these words (e.g. the Pattern List); default = every word
  // includeEmpty: also write words with no delta, as {w, d:[]}, so that loading the
  //               file resets them too ("Load GPOSE Changes" clears each listed word's
  //               delta before applying; words absent from the file are left alone)
  createDeltaArrayForSave(options={}) {
    const { stripFinalGlyphAx=false, indices=undefined, includeEmpty=false } = options;
    const da = [];
    const entries = indices ? indices.map(i => this.list[i]).filter(Boolean) : this.list;
    entries.forEach(we=> {
      if (we.delta) {
        const delta = [];
        const finalIdx = we.delta.length - 1;
        we.delta.forEach((de, dei)=> {
          let diff = false;
          const den = {i:dei};
          if (de.ax && !(stripFinalGlyphAx && dei === finalIdx)) { diff = true; den.ax = de.ax; }
          if (de.dx) { diff = true; den.dx = de.dx; }
          if (de.dy) { diff = true; den.dy = de.dy; }
          if (diff) delta.push(den);
        });
        if ((delta.length > 0) || includeEmpty) {
          da.push({
            w: we.w,
            d: delta,
            dir: we.getDirection(),
          });
        }
      }
    });
    return da;
  }

  /*
   * Apply a deltaArray that has been loaded from JSON5
   */
  applyDeltaArrayEntry(de, options={}) {
    const {addNewWords = true, onlyIfEmpty = false} = options;
      let wse = this.findWord(de.w);
      if (!wse) {
        this._unfound++;
        if (addNewWords) {
          this.addWord(de.w);
          wse = this.findWord(de.w);
          wse.setDirection(de.dir);
          wse.shape(this);
          wse.evaluate(this, options);
        } else {
          return false;
        }
      } else {
        if (onlyIfEmpty && wse.hasDelta()) {
          this._skipped++;
          return false;
        }
        this._found++;
        if (de.dir && (de.dir !== wse.getDirection())) {
          wse.setDirection(de.dir);
          wse.shape(this);
          wse.evaluate(this, options);
        }
      }
      // Now apply the delta...
      if (wse) {
        wse.clearDelta();
        de.d.forEach(ed=> {
          if (ed.i >= wse.delta.length) {
            console.log('!!', ed.i, wse.delta.length, ed, de, wse); //~~!!!!~~
          } else {
            const wed = wse.delta[ed.i];
            if (typeof ed.dx == 'number') wed.dx = ed.dx;
            if (typeof ed.dy == 'number') wed.dy = ed.dy;
            if (typeof ed.ax == 'number') wed.ax = ed.ax;            
          }
        });
        // Now apply the delta
        wse.evaluate(this, options);
        return true;
      }
  }
  applyDeltaArrayFromLoad(da, options={}) {
    this._unfound = 0;
    this._found = 0;
    this._skipped = 0;
    da.forEach(de=> {
      this.applyDeltaArrayEntry(de, options);
    });
    this.buildDeltaChoices();
    this.buildStatistics();
    return {
      found: this._found,
      unfound: this._unfound,
      skipped: this._skipped,
    }
  }

  getEntry(index) {
    return this.list[index];
  }

  getCurrentEntry() { 
    if (typeof this.currentIndex != 'number') return null;
    return this.list[this.currentIndex];
  }
  getCurrentIndex(oneBased) {
    return this.currentIndex + (oneBased?1:0);
  }
  gotoIndex(index, oneBased) {
    if (oneBased) index--;
    if (index < 0) index = 0;
    if (index >= this.list.length) index = this.list.length-1;
    this.leavingCurrentEntry();
    this.currentIndex = index;
  }
  leavingCurrentEntry() {
    // Optional hook: onLeavingEntry(entry, zeroBasedIndex)
    if (this.onLeavingEntry) {
      const ce = this.getCurrentEntry();
      if (ce) this.onLeavingEntry(ce, this.currentIndex);
    }
    /*
    const ce = this.getCurrentEntry();
    if (!ce) return;
    if (!ce.hasEdits()) return;
    */
  }
  gotoNext(which, forwards, firstLast) {
    const patternList = this.filtered.pattern;

    // Pattern list has a deliberate, curated order (not wordlist index order),
    // so it steps through its own array positions rather than sweeping the
    // wordlist and testing membership like the other filters below.
    if (which === 'pattern') {
      this.leavingCurrentEntry();
      if (!patternList || (patternList.length === 0)) return undefined;
      let pos;
      if (firstLast) {
        pos = forwards ? 0 : patternList.length - 1;
      } else {
        const curPos = patternList.indexOf(this.currentIndex);
        if (curPos < 0) {
          // Not currently on a pattern member - land on the nearest end.
          pos = forwards ? 0 : patternList.length - 1;
        } else {
          pos = forwards ? curPos + 1 : curPos - 1;
        }
      }
      if ((pos < 0) || (pos >= patternList.length)) return undefined;
      this.currentIndex = patternList[pos];
      return this.get(this.currentIndex);
    }

    function checkEntry(we, index) {
      if (typeof which == 'number')
        return (which == we.getQuality());
      if (typeof which === 'undefined')
        return true;
      if (typeof which === 'string') {
        if (which === 'edited')
          return we.hasDelta();
        if (which === 'all')
          return true;
      }
      return false;
    }

    this.leavingCurrentEntry();
    const max = this.length();
    const index = this.currentIndex;
    let i;
    if (firstLast) {
      if (forwards)
        i = 0;
      else
        i = max-1;
    } else {
      i = (forwards) ? index+1 : index-1;
    }

    while ((i >= 0) && (i < max)) {
      const entry = wordList.get(i);
      if (checkEntry(entry, i)) {
        this.currentIndex = i;
        return entry;
      }
      if (forwards)
        i++;
      else
        i--;
    }
  }
}

export {
  WordListEntry,
  WordList,
  DEFAULT_IGNORABLE_CODEPOINTS,
}