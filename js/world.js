(function (global) {
  'use strict';

  var LANE_W = 1.6;
  var DRAW_Z = 120;
  var LANES = [0, 1, 2];

  function laneX(lane) {
    return (lane - 1) * LANE_W;
  }

  function World() {
    this.reset();
  }

  World.prototype.reset = function () {
    this.objects = [];
    this.distance = 0;
    this.nextRow = 0;
    this.rows = 0;
  };

  World.prototype.add = function (type, lane, z, y) {
    var hasLane = lane !== null && lane !== undefined && lane >= 0;
    var o = {
      type: type,
      lane: hasLane ? lane : -1,
      x: hasLane ? laneX(lane) : 0,
      z: z,
      y: y == null ? 0 : y,
      phase: Math.random() * Math.PI * 2,
      checked: false,
      dead: false
    };
    this.objects.push(o);
    return o;
  };

  World.prototype.coinLine = function (lane, z, count, spacing, y) {
    for (var i = 0; i < count; i++) {
      this.add('coin', lane, z + i * spacing, y == null ? 0.95 : y);
    }
  };

  World.prototype.coinArc = function (lane, z) {
    var heights = [0.75, 1.25, 1.65, 1.25, 0.75];
    for (var i = 0; i < heights.length; i++) {
      this.add('coin', lane, z + (i - 2) * 1.7, heights[i]);
    }
  };

  World.prototype.spawnRow = function () {
    var d = Math.min(1, this.distance / 2600);
    var lane = (Math.random() * 3) | 0;
    var other = (lane + 1 + ((Math.random() * 2) | 0)) % 3;
    var safe = 3 - lane - other; // the remaining lane index
    var base = this.rows === 0 ? 34 : this.rows === 1 ? 50 : this.rows === 2 ? 76 : DRAW_Z;
    var r = Math.random();
    var i;

    if (this.rows === 0) {
      // Teach the player to grab coins.
      this.coinLine(1, base, 6, 3.4, 0.95);
    } else if (this.rows === 1) {
      // One crate, two clearly open lanes.
      this.add('block', lane, base, 0);
      this.coinLine(other, base - 4, 4, 3, 0.95);
    } else if (r < 0.14) {
      // Full-width hurdle: jump.
      this.add('barrier', -1, base, 0);
      this.coinArc(lane, base);
    } else if (r < 0.28) {
      // Full-width laser gate: slide.
      this.add('laser', -1, base, 0);
      this.coinLine(lane, base - 3, 4, 2.6, 0.35);
    } else if (r < 0.45) {
      // One blocked lane, reward a free one.
      this.add('block', lane, base, 0);
      this.coinLine(other, base - 4, 5, 2.8, 0.95);
      if (Math.random() < 0.35) this.add('gem', safe, base + 5, 1.0);
    } else if (r < 0.62) {
      // Two blocked lanes, one safe corridor.
      for (i = 0; i < 3; i++) {
        if (i !== safe) this.add('block', i, base, 0);
      }
      this.coinLine(safe, base - 5, 6, 2.6, 0.95);
    } else if (r < 0.74) {
      // Hurdle plus a crate: jump in a lane that is not blocked.
      this.add('barrier', -1, base, 0);
      this.add('block', lane, base, 0);
      var jumpLane = lane === 1 ? other : 1;
      this.coinArc(jumpLane, base);
    } else if (r < 0.89) {
      // Breathing room: a coin snake.
      var startLane = lane;
      for (i = 0; i < 8; i++) {
        var l = i < 3 ? startLane : i < 5 ? other : safe;
        this.add('coin', l, base + i * 2.6, 0.95);
      }
      if (Math.random() < 0.5) this.add('gem', safe, base + 8 * 2.6 + 3, 1.0);
    } else {
      // Power-up row.
      var power = Math.random() < 0.55 ? 'shield' : 'magnet';
      this.add(power, lane, base, 0.95);
      this.add('block', other, base, 0);
      this.coinLine(safe, base - 3, 3, 2.8, 0.95);
    }

    this.rows++;
    var gap = Math.max(15, 28 - d * 9) + Math.random() * 7;
    if (this.rows < 3) gap += 8;
    this.nextRow = gap;
  };

  World.prototype.update = function (dt, speed) {
    var dz = speed * dt;
    this.distance += dz;
    this.nextRow -= dz;

    var objs = this.objects;
    for (var i = 0; i < objs.length; i++) {
      objs[i].z -= dz;
    }
    // Remove objects behind the camera and collected objects.
    var kept = [];
    for (var j = 0; j < objs.length; j++) {
      if (!objs[j].dead && objs[j].z > -10) kept.push(objs[j]);
    }
    this.objects = kept;

    while (this.nextRow <= 0) this.spawnRow();
  };

  World.LANE_W = LANE_W;
  World.DRAW_Z = DRAW_Z;
  World.LANES = LANES;
  World.laneX = laneX;

  global.VRWorld = World;
})(typeof window !== 'undefined' ? window : this);
