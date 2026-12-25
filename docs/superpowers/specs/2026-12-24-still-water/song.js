// A sit as sound, thirty times faster than it was. Each in-breath is a note, lower
// the longer it lasted, so the melody slows and sinks as the sitter settles. The
// tone underneath is the heart itself: 60 beats a minute, thirty times faster and
// two octaves up, is 120 Hz, and the breath's pull on the heart is its vibrato.
(function (root) {
  'use strict';
  var SPEED = 30, SHORTEST = 20;
  var NOTES = [146.83, 164.81, 196, 220, 246.94, 293.66, 329.63, 392, 440, 493.88]; // D E G A B, a yo scale
  var BOWL = [[1, 1, .6], [1.004, .6, .6], [2.76, .5, .9], [5.4, .25, 1.4], [8.93, .12, 2]];

  function length(sit) { return Math.max(SHORTEST, sit.secs / SPEED); }

  function bowl(audio, out, at, level) {
    BOWL.forEach(function (p) {
      var o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 262 * p[0];
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level * p[1] / 2.47, at + .005); g.gain.setTargetAtTime(0, at + .005, 1 / p[2]);
      o.connect(g).connect(out); o.start(at); o.stop(at + 6);
    });
  }
  function note(audio, out, at, hz, bright) {
    [[1, .05, .55], [2, bright ? .017 : .005, .3], [3.01, bright ? .007 : 0, .18]].forEach(function (p) {
      if (!p[1]) return;
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = hz * p[0];
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(p[1], at + .022); g.gain.setTargetAtTime(0, at + .03, p[2]);
      o.connect(g).connect(out); o.start(at); o.stop(at + 2.6);
    });
  }
  function knock(audio, out, at) {
    [[410, .2, .035], [1130, .09, .014]].forEach(function (p) {
      var o = audio.createOscillator(), g = audio.createGain();
      o.frequency.setValueAtTime(p[0] * 1.25, at); o.frequency.exponentialRampToValueAtTime(p[0], at + .03);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(p[1], at + .002); g.gain.setTargetAtTime(0, at + .004, p[2]);
      o.connect(g).connect(out); o.start(at); o.stop(at + .5);
    });
  }

  // Schedules the whole sit on `audio` from `start`; returns how long it plays.
  function schedule(audio, out, sit, start) {
    var secs = length(sit), rate = sit.secs / secs, bold = {};
    sit.marks.forEach(function (m) { bold[Math.round(m[1])] = m[4]; });
    bowl(audio, out, start, .2);
    var drone = audio.createOscillator(), soft = audio.createGain(), curve = [], at = 0, t = 0, i = 0, steps = Math.ceil(secs * 60);
    for (var k = 0; k < steps; k++) {
      var moment = k / steps * sit.secs;
      while (i < sit.beats.length - 1 && t < moment) { t += sit.beats[i] / 100; i++; }
      at = 60 / (sit.beats[Math.max(1, i)] / 100); curve.push(at * 2);
    }
    drone.type = 'triangle';
    drone.frequency.setValueCurveAtTime(new Float32Array(curve), start, secs);
    soft.gain.setValueAtTime(0, start); soft.gain.linearRampToValueAtTime(.055, start + 2.5); soft.gain.setValueAtTime(.055, start + secs - 1.5); soft.gain.linearRampToValueAtTime(0, start + secs + .5);
    drone.connect(soft).connect(out); drone.start(start); drone.stop(start + secs + .6);
    var inhales = sit.breath.map(function (b) { return b[1]; }), low = Math.min.apply(null, inhales), high = Math.max.apply(null, inhales);
    sit.breath.forEach(function (b) {
      var n = Math.round((1 - (b[1] - low) / Math.max(.1, high - low)) * (NOTES.length - 1));
      note(audio, out, start + b[0] / rate, NOTES[n], bold[Math.round(b[0])]);
    });
    sit.movements.forEach(function (m) { knock(audio, out, start + m / rate); });
    bowl(audio, out, start + secs, .2);
    return secs;
  }

  var playing = null;
  function stop() {
    if (!playing) return;
    var p = playing; playing = null;
    p.out.gain.cancelScheduledValues(0); p.out.gain.setTargetAtTime(0, p.audio.currentTime, .06);
    setTimeout(function () { p.audio.close(); }, 500);
    if (p.ended) p.ended();
  }
  function play(sit, ended) {
    stop();
    var audio = new (root.AudioContext || root.webkitAudioContext)(), out = audio.createGain();
    out.connect(audio.destination); audio.resume();
    var start = audio.currentTime + .12, secs = schedule(audio, out, sit, start);
    playing = { audio: audio, out: out, sit: sit, start: start, secs: secs, ended: ended };
  }
  // Where in the sit the song is, in seconds of the sit; null when nothing plays.
  function moment() {
    if (!playing) return null;
    var gone = playing.audio.currentTime - playing.start;
    if (gone > playing.secs + 4.5) { stop(); return null; }
    return Math.max(0, Math.min(1, gone / playing.secs)) * playing.sit.secs;
  }

  root.Song = { play: play, stop: stop, moment: moment, playing: function () { return playing && playing.sit; }, length: length, schedule: schedule, bowl: bowl };
})(window);
