package io.github.bakzzi.pokemonidle;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.HashMap;
import java.util.Map;
import java.util.TreeMap;
import org.json.JSONObject;

/** Persist each daily update in the same transaction as its lifetime counter. */
final class DailyHistoryStore {
    private final SharedPreferences current, archive;
    final DailyHistory history;
    private String lastDay = "";

    DailyHistoryStore(Context context, SharedPreferences current) {
        this.current = current;
        archive = context.getSharedPreferences("dailyHistory", Context.MODE_PRIVATE);
        history = new DailyHistory(key -> {
            long live = current.getLong(key, -1);
            return live < 0 ? archive.getLong(key, -1) : live;
        });
    }

    SharedPreferences.Editor save(String day) {
        SharedPreferences.Editor edit = current.edit();
        // Closed days need not get rewritten on every sample. Copy committed
        // values first. A restart between writes leaves identical absolute rows.
        if (!lastDay.equals(day)) {
            Map<String, Long> closed = new HashMap<>();
            for (Map.Entry<String, ?> entry : current.getAll().entrySet()) {
                String key = entry.getKey();
                if (key.startsWith(DailyHistory.PREFIX) && !key.startsWith(DailyHistory.PREFIX + day + ".")
                        && entry.getValue() instanceof Long count) closed.put(key, count);
            }
            if (!closed.isEmpty()) {
                SharedPreferences.Editor copy = archive.edit();
                closed.forEach(copy::putLong);
                if (copy.commit()) closed.keySet().forEach(edit::remove);
            }
            lastDay = day;
        }
        history.pending.forEach(edit::putLong);
        history.pending.clear();
        return edit;
    }

    static String read(Context context) {
        // Read active snapshots first, then overlay them on the archive. This
        // also handles a rollover between the two reads without losing a day.
        Map<String, ?> usage = context.getSharedPreferences("steps", Context.MODE_PRIVATE).getAll();
        Map<String, ?> touches = TouchService.preferences(context).getAll();
        Map<String, Map<String, Long>> rows = new TreeMap<>();
        DailyHistory.merge(rows, context.getSharedPreferences("dailyHistory", Context.MODE_PRIVATE).getAll());
        DailyHistory.merge(rows, usage);
        DailyHistory.merge(rows, touches);
        // Accessibility may have been disabled before the first launch after an update.
        includeSavedDay(rows, touches, "day", "today", "touches");
        includeSavedDay(rows, usage, "usageDay", "usageTodayMillis", "usageMillis");
        return new JSONObject(rows).toString();
    }

    private static void includeSavedDay(Map<String, Map<String, Long>> rows, Map<String, ?> source,
                                        String key, String value, String field) {
        if (source.get(key) instanceof String day && day.length() == 10 && source.get(value) instanceof Long count)
            rows.computeIfAbsent(day, d -> new HashMap<>()).putIfAbsent(field, count);
    }
}
