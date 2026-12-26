package com.lostak.roost

import org.json.JSONObject
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The miles of a drive, added up from where the phone says it is. costs.js does the same for the browser (driveNew,
 * driveFix); both are held to test/fixtures/drive-cases.json. A place counts once the phone is clearly away from the last
 * one, so standing still adds nothing however much the reading wanders. Only the last place is kept, never the way.
 */
class DriveMeter(val from: Long, metres: Double = 0.0, moved: Long = from) {
    class Fix(val t: Long, val lat: Double, val lon: Double, val acc: Double)

    var metres = metres; private set
    var moved = moved; private set
    /** Part of it was measured in a straight line: no signal in between, so it was at least this far. */
    var gap = false; private set
    private var at: Fix? = null; private var bad = 0

    val miles get() = Math.round((metres / 1609.344 + 1e-9) * 10) / 10.0
    fun parked(now: Long) = now - moved >= PARKED
    /** Nothing for so long that whoever drove has forgotten it. */
    fun over(now: Long) = now - moved >= OVER

    /** One reading; true when it added to the miles. */
    fun add(f: Fix): Boolean {
        val a = at
        if (!(f.acc <= ROUGH) || !(Math.abs(f.lat) <= 90) || !(Math.abs(f.lon) <= 180) || (a != null && f.t <= a.t)) return false
        if (a == null || (a.t < from - OLD && f.t - a.t > OLD)) { at = f; return false }   // a reading kept from before you set off is where the phone was, not the start
        val d = between(a, f); val ms = f.t - a.t
        if (d < max(STEP, 1.5 * max(f.acc, a.acc))) { bad = 0; return false }
        if (d / (ms / 1000.0) > TOO_FAST) { if (++bad >= 3) { at = f; bad = 0 }; return false }   // a wrong reading; three in a row and the one before them was wrong
        if (ms > GAP_MS && d > GAP_M) gap = true
        metres += d; moved = f.t; at = f; bad = 0
        return true
    }

    override fun toString(): String = JSONObject().put("from", from).put("m", metres).put("moved", moved).put("gap", gap)
        .apply { at?.let { put("t", it.t).put("lat", it.lat).put("lon", it.lon).put("acc", it.acc) } }.toString()

    companion object {
        private const val ROUGH = 60.0; private const val STEP = 25.0; private const val TOO_FAST = 70.0
        private const val GAP_MS = 3 * 60_000L; private const val GAP_M = 1000.0; private const val OLD = 60_000L
        const val PARKED = 20 * 60_000L; const val OVER = 3 * 3_600_000L

        fun of(json: String): DriveMeter? = try {
            val o = JSONObject(json); val m = o.getDouble("m"); val from = o.getLong("from")
            if (m.isNaN() || m < 0) null else DriveMeter(from, m, o.getLong("moved")).apply { gap = o.optBoolean("gap"); if (o.has("lat")) at = Fix(o.getLong("t"), o.getDouble("lat"), o.getDouble("lon"), o.getDouble("acc")) }
        } catch (_: Exception) { null }

        private fun between(a: Fix, b: Fix): Double {
            val r = Math.PI / 180; val x = sin((b.lat - a.lat) * r / 2); val y = sin((b.lon - a.lon) * r / 2)
            return 2 * 6371008.8 * asin(min(1.0, sqrt(x * x + cos(a.lat * r) * cos(b.lat * r) * y * y)))
        }
    }
}
