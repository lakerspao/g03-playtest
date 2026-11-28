/*
 * ZzFX v1.4.0 (Frank Force, MIT) + ZzFXM v2.0.3 (Keith Clark, MIT)
 * Classic-script UMD/global bundle for G03 prototype.
 * Sources:
 * - https://cdn.jsdelivr.net/gh/KilledByAPixel/ZzFX@master/ZzFX.js
 * - https://cdn.jsdelivr.net/gh/keithclark/ZzFXM@master/zzfxm.min.js
 * Modification: wrapped as classic script globals (ZZFX, zzfx, zzfxG, zzfxR, zzfxM)
 * with lazy AudioContext creation so AudioContext is only initialized after a user gesture.
 */
/*
  ZzFX MIT License
  Copyright (c) 2019 - Frank Force

  ZzFXM MIT License
  Copyright (c) 2020 - Keith Clark

  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
*/
(function (global) {
  'use strict';

  var ZZFX = {
    volume: 0.3,
    sampleRate: 44100,
    audioContext: null,

    ensureContext: function () {
      if (!this.audioContext) {
        var AC = global.AudioContext || global.webkitAudioContext;
        if (AC) this.audioContext = new AC();
      }
      return this.audioContext;
    },

    play: function () {
      return this.playSamples([this.buildSamples.apply(this, arguments)]);
    },

    playSamples: function (sampleChannels, volumeScale, rate, pan, loop) {
      if (volumeScale === undefined) volumeScale = 1;
      if (rate === undefined) rate = 1;
      if (pan === undefined) pan = 0;
      if (loop === undefined) loop = false;
      var ctx = this.ensureContext();
      if (!ctx) return null;

      var channelCount = sampleChannels.length;
      var sampleLength = sampleChannels[0].length;
      var buffer = ctx.createBuffer(channelCount, sampleLength, this.sampleRate);
      var source = ctx.createBufferSource();

      for (var i = 0; i < channelCount; i++) {
        buffer.getChannelData(i).set(sampleChannels[i]);
      }
      source.buffer = buffer;
      source.playbackRate.value = rate;
      source.loop = loop;

      var gainNode = ctx.createGain();
      gainNode.gain.value = this.volume * volumeScale;
      gainNode.connect(ctx.destination);
      source.gainNode = gainNode;

      if (typeof StereoPannerNode !== 'undefined') {
        var pannerNode = new StereoPannerNode(ctx, { pan: pan });
        source.connect(pannerNode).connect(gainNode);
      } else {
        source.connect(gainNode);
      }
      source.start();
      return source;
    },

    buildSamples: function (
      volume,
      randomness,
      frequency,
      attack,
      sustain,
      release,
      shape,
      shapeCurve,
      slide,
      deltaSlide,
      pitchJump,
      pitchJumpTime,
      repeatTime,
      noise,
      modulation,
      bitCrush,
      delay,
      sustainVolume,
      decay,
      tremolo,
      filter
    ) {
      if (volume === undefined) volume = 1;
      if (randomness === undefined) randomness = 0.05;
      if (frequency === undefined) frequency = 220;
      if (attack === undefined) attack = 0;
      if (sustain === undefined) sustain = 0;
      if (release === undefined) release = 0.1;
      if (shape === undefined) shape = 0;
      if (shapeCurve === undefined) shapeCurve = 1;
      if (slide === undefined) slide = 0;
      if (deltaSlide === undefined) deltaSlide = 0;
      if (pitchJump === undefined) pitchJump = 0;
      if (pitchJumpTime === undefined) pitchJumpTime = 0;
      if (repeatTime === undefined) repeatTime = 0;
      if (noise === undefined) noise = 0;
      if (modulation === undefined) modulation = 0;
      if (bitCrush === undefined) bitCrush = 0;
      if (delay === undefined) delay = 0;
      if (sustainVolume === undefined) sustainVolume = 1;
      if (decay === undefined) decay = 0;
      if (tremolo === undefined) tremolo = 0;
      if (filter === undefined) filter = 0;

      var sampleRate = this.sampleRate,
        PI2 = Math.PI * 2,
        abs = Math.abs,
        sign = function (v) { return v < 0 ? -1 : 1; },
        startSlide = (slide *= (500 * PI2) / sampleRate / sampleRate),
        startFrequency = (frequency *=
          ((1 + randomness * 2 * Math.random() - randomness) * PI2) / sampleRate),
        modOffset = 0,
        repeat = 0,
        crush = 0,
        jump = 1,
        length,
        b,
        t = 0,
        i = 0,
        s = 0,
        f,
        quality = 2,
        w = (PI2 * abs(filter) * 2) / sampleRate,
        cos = Math.cos(w),
        alpha = Math.sin(w) / 2 / quality,
        a0 = 1 + alpha,
        a1 = (-2 * cos) / a0,
        a2 = (1 - alpha) / a0,
        b0 = (1 + sign(filter) * cos) / 2 / a0,
        b1 = -(sign(filter) + cos) / a0,
        b2 = b0,
        x2 = 0,
        x1 = 0,
        y2 = 0,
        y1 = 0;

      var minAttack = 9;
      attack = attack * sampleRate || minAttack;
      decay *= sampleRate;
      sustain *= sampleRate;
      release *= sampleRate;
      delay *= sampleRate;
      deltaSlide *= (500 * PI2) / Math.pow(sampleRate, 3);
      modulation *= PI2 / sampleRate;
      pitchJump *= PI2 / sampleRate;
      pitchJumpTime *= sampleRate;
      repeatTime = (repeatTime * sampleRate) | 0;

      length = (attack + decay + sustain + release + delay) | 0;
      b = new Float32Array(length > 0 ? length : 0);

      for (; i < length; b[i++] = s * volume) {
        if (!(++crush % ((bitCrush * 100) | 0))) {
          s = shape
            ? shape > 1
              ? shape > 2
                ? shape > 3
                  ? shape > 4
                    ? (t / PI2) % 1 < shapeCurve / 2 ? 1 : -1
                    : Math.sin(t * t * t)
                  : Math.max(Math.min(Math.tan(t), 1), -1)
                : 1 - ((((2 * t) / PI2) % 2) + 2) % 2
              : 1 - 4 * abs(Math.round(t / PI2) - t / PI2)
            : Math.sin(t);

          s =
            (repeatTime
              ? 1 - tremolo + tremolo * Math.sin((PI2 * i) / repeatTime)
              : 1) *
            (shape > 4 ? s : sign(s) * Math.pow(abs(s), shapeCurve)) *
            (i < attack
              ? i / attack
              : i < attack + decay
              ? 1 - ((i - attack) / decay) * (1 - sustainVolume)
              : i < attack + decay + sustain
              ? sustainVolume
              : i < length - delay
              ? ((length - i - delay) / release) * sustainVolume
              : 0);

          s = delay
            ? s / 2 +
              (delay > i
                ? 0
                : (i < length - delay ? 1 : (length - i) / delay) *
                  (b[(i - delay) | 0] / 2 / volume))
            : s;

          if (filter) {
            s = y1 = b2 * x2 + b1 * (x2 = x1) + b0 * (x1 = s) - a2 * y2 - a1 * (y2 = y1);
          }
        }

        f = (frequency += slide += deltaSlide) * Math.cos(modulation * modOffset++);
        t += f + f * noise * (((i * i * PI2) % 2) - 1);

        if (jump && ++jump > pitchJumpTime) {
          frequency += pitchJump;
          startFrequency += pitchJump;
          jump = 0;
        }

        if (repeatTime && !(++repeat % repeatTime)) {
          frequency = startFrequency;
          slide = startSlide;
          jump = jump || 1;
        }
      }

      return b;
    },

    getNote: function (semitoneOffset, rootNoteFrequency) {
      if (semitoneOffset === undefined) semitoneOffset = 0;
      if (rootNoteFrequency === undefined) rootNoteFrequency = 440;
      return rootNoteFrequency * Math.pow(2, semitoneOffset / 12);
    }
  };

  function zzfx() {
    return ZZFX.play.apply(ZZFX, arguments);
  }

  function zzfxG() {
    return ZZFX.buildSamples.apply(ZZFX, arguments);
  }

  var zzfxR = ZZFX.sampleRate;

  //! ZzFXM (v2.0.3) | (C) Keith Clark | MIT | https://github.com/keithclark/ZzFXM
  var zzfxM = function (n, f, t, e) {
    if (e === undefined) e = 125;
    var l, o, z, r, g, h, x, a, u, c, d, i, m, p, G,
      M = 0,
      R = [],
      b = [],
      j = [],
      k = 0,
      q = 0,
      s = 1,
      v = {},
      w = ((zzfxR / e) * 60) >> 2;
    for (; s; k++) {
      R = [(s = a = d = m = 0)];
      t.map(function (patIdx, seqIdx) {
        for (
          x = f[patIdx][k] || [0, 0, 0],
            s |= !!f[patIdx][k],
            G = m + (f[patIdx][0].length - 2 - !a) * w,
            p = seqIdx == t.length - 1,
            o = 2,
            r = m;
          o < x.length + p;
          a = ++o
        ) {
          for (
            g = x[o],
              u = (o == x.length + p - 1 && p) || (c != (x[0] || 0)) | g | 0,
              z = 0;
            z < w && a;
            z++ > w - 99 && u ? (i += (i < 1) / 99) : 0
          ) {
            h = ((1 - i) * R[M++]) / 2 || 0;
            b[r] = (b[r] || 0) - h * q + h;
            j[r] = (j[r++] || 0) + h * q + h;
          }
          if (g) {
            i = g % 1;
            q = x[1] || 0;
            if ((g |= 0)) {
              var key = (c = x[(M = 0)] || 0) + ',' + g;
              R = v[key];
              if (!R) {
                l = n[c].slice();
                l[2] = (l[2] === undefined ? 220 : l[2]) * Math.pow(2, (g - 12) / 12);
                R = v[key] = g > 0 ? zzfxG.apply(null, l) : [];
              }
            }
          }
        }
        m = G;
      });
    }
    return [b, j];
  };

  global.ZZFX = ZZFX;
  global.zzfx = zzfx;
  global.zzfxG = zzfxG;
  global.zzfxR = zzfxR;
  global.zzfxM = zzfxM;
})(typeof window !== 'undefined' ? window : globalThis);
