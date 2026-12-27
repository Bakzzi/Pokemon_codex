package io.github.bakzzi.pokemonidle;

import java.time.Instant;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;

public final class DailyHistoryTest {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final long MIDNIGHT = Instant.parse("2026-12-31T15:00:00Z").toEpochMilli();
    private static final String DEC = "2026-12-31", JAN = "2027-01-01";

    private static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }

    private final Map<String, Long> saved = new HashMap<>();
    private DailyHistory history = open();
    private DailyHistory open() { return new DailyHistory(key -> saved.getOrDefault(key, -1L)); }
    private Map<String, Map<String, Long>> save() {
        saved.putAll(history.pending);
        history.pending.clear();
        Map<String, Map<String, Long>> rows = new HashMap<>();
        DailyHistory.merge(rows, saved);
        return rows;
    }

    private void legacy() {
        UsageLedger u = new UsageLedger();
        u.day = DEC; u.month = "2026-12";
        u.totalMillis = 7_215_000; u.todayMillis = 15_000; u.monthMillis = 120_000; u.bonusActions = 1;
        history.seed(u.day, "usageMillis", u.todayMillis);
        history.seed(DEC, "touches", 72);
        history.rollover(u, MIDNIGHT - 5000, SEOUL);
        save();
        history = open();
        history.seed(u.day, "usageMillis", u.todayMillis);
        history.seed(DEC, "touches", 72);
        u.start(true, 1000, 2);
        history.rollover(u, MIDNIGHT, SEOUL); // date receiver before the next timed sample
        save();
        history.sample(u, true, 26_000, 2, MIDNIGHT + 20_000, SEOUL);
        history.sample(u, true, 26_000, 2, MIDNIGHT + 20_000, SEOUL);
        var rows = save();
        check(rows.size() == 2 && rows.get(DEC).equals(Map.of("usageMillis", 20_000L, "touches", 72L)),
                "Legacy totals should not be split into guessed days, touches or bonuses");
        check(rows.get(JAN).equals(Map.of("usageMillis", 20_000L, "actions", 1L, "bonusActions", 0L)),
                "Unobserved touches must be absent");
        check(u.totalMillis == 7_240_000 && u.monthMillis == 20_000 && u.todayMillis == 20_000
                && u.bonusActions == 1, "Existing usage totals or month rollover changed");
    }

    private void boundary() {
        UsageLedger u = new UsageLedger();
        u.totalMillis = 10_000;
        history.rollover(u, MIDNIGHT - 3_595_000, SEOUL);
        u.start(true, 0, 1);
        history.sample(u, true, 3_580_000, 1, MIDNIGHT - 15_000, SEOUL);
        save();
        history.sample(u, false, 3_605_000, 1, MIDNIGHT + 10_000, SEOUL);
        var rows = save();
        check(rows.get(DEC).equals(Map.of("usageMillis", 3_595_000L, "actions", 180L, "bonusActions", 0L)),
                "Timed actions must use the previous lifetime remainder");
        check(rows.get(JAN).equals(Map.of("usageMillis", 10_000L, "actions", 1L, "bonusActions", 1L)),
                "Continuous-use bonus belongs on the day the threshold was crossed");
        history = open();
        history.seed(u.day, "usageMillis", u.todayMillis);
        history.rollover(u, MIDNIGHT + 20_000, SEOUL);
        u.start(true, 100, 2);
        history.sample(u, false, 5100, 2, MIDNIGHT + 25_000, SEOUL);
        history.sample(u, true, 6100, 3, MIDNIGHT + 26_000, SEOUL);
        check(save().get(JAN).equals(Map.of("usageMillis", 15_000L, "actions", 2L, "bonusActions", 1L)),
                "Service restart, unlock or reboot lost or duplicated earnings");
        history.rollover(u, MIDNIGHT + 3 * 86_400_000, SEOUL);
        rows = save();
        check(rows.size() == 3 && rows.get("2027-01-04").get("usageMillis") == 0,
                "Missing days should not become observed zero days");
    }

    private void touches() {
        TouchLedger t = new TouchLedger();
        t.day = DEC; t.month = "2026-12"; t.today = 32; t.total = 420; t.monthTotal = 100;
        history.seed(t.day, "touches", t.today);
        if (t.record(true, 5, 100, MIDNIGHT - 1, SEOUL)) history.touches(t.day, 1);
        if (t.record(true, 5, 200, MIDNIGHT - 1, SEOUL)) history.touches(t.day, 1);
        save();
        t.rollover(MIDNIGHT, SEOUL);
        history.touches(t.day, 0);
        check(save().get(JAN).equals(Map.of("touches", 0L)), "Connected zero-touch day missing");
        history = open();
        history.seed(t.day, "touches", t.today);
        if (t.record(false, 5, 300, MIDNIGHT + 1, SEOUL)) history.touches(t.day, 1);
        var rows = save();
        check(t.total == 422 && t.monthTotal == 1 && t.today == 1 && rows.get(DEC).get("touches") == 33
                && rows.get(JAN).get("touches") == 1, "Scroll debounce, reload or old month incorrect");
        DailyHistory.merge(rows, Map.of("daily.2026-12-31.touches", 33L, "other", 900L));
        check(rows.get(DEC).equals(Map.of("touches", 33L)), "Archive overlap added a day twice");
    }

    private void daylightSavings() {
        ZoneId zone = ZoneId.of("America/New_York");
        long start = Instant.parse("2026-03-08T05:00:00Z").toEpochMilli();
        long duration = 23 * 3_600_000L;
        UsageLedger u = new UsageLedger();
        history.rollover(u, start, zone);
        u.start(true, 0, 1);
        history.sample(u, false, duration, 1, start + duration, zone);
        var rows = save();
        check(rows.get("2026-03-08").get("usageMillis") == duration
                && rows.get("2026-03-09").get("usageMillis") == 0, "Local day is not always 24 hours");
    }

    public static void main(String[] args) {
        new DailyHistoryTest().legacy();
        new DailyHistoryTest().boundary();
        new DailyHistoryTest().touches();
        new DailyHistoryTest().daylightSavings();
        System.out.println("DailyHistory: legacy, replay, local midnight, monthly rollover, bonuses, missing/zero, touches, DST passed");
    }
}
