/*
 * vendor/spring.js — Critically-damped spring smoothers (damp / dampAngle)
 * Extracted verbatim from pmndrs/maath v0.10.8 (src/easing.ts + src/misc.ts)
 * Source: https://cdn.jsdelivr.net/npm/maath@0.10.8/
 * License: MIT (Copyright (c) 2021 Poimandres)
 *
 * Adapted to classic script global `window.SPRING` with zero external dependencies.
 * Based on Game Programming Gems 4, Chapter 1.10 (Critically Damped Spring).
 */
(function (global) {
  'use strict';

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function repeat(t, length) {
    return clamp(t - Math.floor(t / length) * length, 0, length);
  }

  function deltaAngle(current, target) {
    var delta = repeat(target - current, Math.PI * 2);
    if (delta > Math.PI) delta -= Math.PI * 2;
    return delta;
  }

  function exp(t) {
    return 1 / (1 + t + 0.48 * t * t + 0.235 * t * t * t);
  }

  /**
   * Damp, based on Game Programming Gems 4 Chapter 1.10.
   * Return value indicates whether the animation is still running.
   */
  function damp(current, prop, target, smoothTime, delta, maxSpeed, easing, eps) {
    if (smoothTime === undefined) smoothTime = 0.25;
    if (delta === undefined) delta = 0.01;
    if (maxSpeed === undefined) maxSpeed = Infinity;
    if (easing === undefined) easing = exp;
    if (eps === undefined) eps = 0.001;

    var vel = 'velocity_' + prop;
    if (current.__damp === undefined) current.__damp = {};
    if (current.__damp[vel] === undefined) current.__damp[vel] = 0;

    if (Math.abs(current[prop] - target) <= eps) {
      current[prop] = target;
      return false;
    }

    smoothTime = Math.max(0.0001, smoothTime);
    var omega = 2 / smoothTime;
    var t = easing(omega * delta);
    var change = current[prop] - target;
    var originalTo = target;

    var maxChange = maxSpeed * smoothTime;
    change = Math.min(Math.max(change, -maxChange), maxChange);
    target = current[prop] - change;

    var temp = (current.__damp[vel] + omega * change) * delta;
    current.__damp[vel] = (current.__damp[vel] - omega * temp) * t;
    var output = target + (change + temp) * t;

    if ((originalTo - current[prop] > 0.0) === (output > originalTo)) {
      output = originalTo;
      current.__damp[vel] = delta > 0 ? (output - originalTo) / delta : 0;
    }

    current[prop] = output;
    return true;
  }

  /**
   * DampAngle, with shortest-path angular wrapping.
   */
  function dampAngle(current, prop, target, smoothTime, delta, maxSpeed, easing, eps) {
    return damp(current, prop, current[prop] + deltaAngle(current[prop], target), smoothTime, delta, maxSpeed, easing, eps);
  }

  global.SPRING = {
    exp: exp,
    deltaAngle: deltaAngle,
    damp: damp,
    dampAngle: dampAngle
  };
})(typeof window !== 'undefined' ? window : globalThis);
