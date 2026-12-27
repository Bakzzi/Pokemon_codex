package io.github.bakzzi.pokemonidle;

import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;
import java.util.function.ToLongFunction;

/** Absolute local counters, independent of game saves and spending cursors. */
final class DailyHistory {
    private static final long ACTION_MILLIS = 20_000;
    static final String PREFIX = "daily.";
    private final ToLongFunction<String> read;
    final Map<String, Long> pending = new HashMap<>();

    DailyHistory(ToLongFunction<String> read) { this.read = read; }

    private long value(String key) {
        Long updated = pending.get(key);
        return updated != null ? updated : read.applyAsLong(key);
    }

    private long add(String key, long delta) {
        long old = value(key);
        long next = Math.max(0, old) + delta;
        if (old != next) pending.put(key, next);
        return next;
    }

    // Only legacy counters with an explicit date can be recovered. A positive
    // legacy day has no record of its hourly bonuses, so omit both action fields.
    void seed(String day, String field, long count) {
        if (day == null || day.length() != 10) return;
        String key = PREFIX + day + "." + field;
        if (value(key) < 0) add(key, count);
    }

    long touches(String day, long delta) {
        return add(PREFIX + day + ".touches", delta);
    }

    private long usage(String day, long millis, long actions, long bonus) {
        String prefix = PREFIX + day + ".";
        if (value(prefix + "usageMillis") <= 0 || value(prefix + "actions") >= 0) {
            add(prefix + "actions", actions + bonus);
            add(prefix + "bonusActions", bonus);
        }
        return add(prefix + "usageMillis", millis);
    }

    void rollover(UsageLedger ledger, long now, ZoneId zone) {
        ledger.rollover(now, zone);
        ledger.todayMillis = usage(ledger.day, 0, 0, 0);
    }

    void sample(UsageLedger ledger, boolean active, long elapsed, long boot, long now, ZoneId zone) {
        long before = ledger.totalMillis, bonuses = ledger.bonusActions, streak = ledger.streakRemainder();
        ledger.sample(active, elapsed, boot, now, zone);
        long remaining = ledger.totalMillis - before, availableBonuses = ledger.bonusActions - bonuses;
        // Attribute a cross-midnight sample in elapsed order, retaining both
        // the lifetime 20-second remainder and the continuous-use hour remainder.
        while (remaining > 0) {
            long start = now - remaining;
            long part = Math.min(remaining, WalkingCounter.nextMidnight(start, zone) - start);
            long actions = (before + part) / ACTION_MILLIS - before / ACTION_MILLIS;
            long bonus = Math.min(availableBonuses, (streak + part) / UsageLedger.HOUR_MILLIS);
            usage(WalkingCounter.dayKey(start, zone), part, actions, bonus);
            availableBonuses -= bonus;
            streak = (streak + part) % UsageLedger.HOUR_MILLIS;
            before += part;
            remaining -= part;
        }
        ledger.todayMillis = usage(ledger.day, 0, 0, 0);
    }

    static void merge(Map<String, Map<String, Long>> rows, Map<String, ?> source) {
        for (Map.Entry<String, ?> entry : source.entrySet()) {
            String key = entry.getKey();
            if (!key.startsWith(PREFIX) || !(entry.getValue() instanceof Long count)) continue;
            int end = PREFIX.length() + 10;
            if (key.length() <= end || key.charAt(end) != '.') continue;
            String field = key.substring(end + 1);
            if (!field.equals("usageMillis") && !field.equals("touches")
                    && !field.equals("actions") && !field.equals("bonusActions")) continue;
            rows.computeIfAbsent(key.substring(PREFIX.length(), end), d -> new HashMap<>()).put(field, count);
        }
    }
}
