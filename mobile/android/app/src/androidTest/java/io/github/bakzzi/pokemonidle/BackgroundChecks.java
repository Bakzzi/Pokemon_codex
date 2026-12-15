package io.github.bakzzi.pokemonidle;

import android.app.*;
import android.content.*;
import android.os.*;
import java.util.concurrent.TimeUnit;
import org.json.*;

final class BackgroundChecks {
    private static void check(boolean ok,String message){if(!ok)throw new AssertionError(message);}
    private static long consumed(AdventureStore store)throws Exception{return new JSONObject(store.read()).getJSONObject("mobile").optLong("usageConsumed",0);}
    private static JSONObject movement(AdventureStore store)throws Exception{return new JSONObject(store.read()).getJSONObject("game").optJSONObject("mapTravel");}
    private static String gameplay(AdventureStore store)throws Exception{
        JSONObject game=new JSONObject(store.read()).getJSONObject("game");
        JSONObject state=new JSONObject();
        for(String key:new String[]{"activeId","owned","seen","caught","badges","battles","journal","battle"}){
            state.put(key,game.opt(key));
        }
        // Rehydrating the presentation can shift deadlines without advancing a turn.
        JSONObject pending=game.optJSONObject("pendingBattle");
        if(pending!=null){pending.remove("at");state.put("pendingBattle",pending);}
        return state.toString();
    }
    private static void await(BackgroundAdventure runner,AdventureStore store,long expected)throws Exception{
        await(runner,store,"usageConsumed",expected);
    }
    private static void await(BackgroundAdventure runner,AdventureStore store,String cursor,long expected)throws Exception{
        long end=SystemClock.elapsedRealtime()+45000;
        do{runner.barrier().get(45,TimeUnit.SECONDS);if(new JSONObject(store.read()).getJSONObject("mobile").optLong(cursor,0)==expected)return;Thread.sleep(50);}while(SystemClock.elapsedRealtime()<end);
        check(false,"Paid cursor differs for "+cursor+": "+store.read());
    }
    private static void awaitTouches(BackgroundAdventure runner,AdventureStore store,long expected)throws Exception{
        long end=SystemClock.elapsedRealtime()+15000;
        do {
            runner.barrier().get(15,TimeUnit.SECONDS);
            JSONObject account=movement(store);
            if(account!=null&&account.optLong("touchesObserved",-1)==expected)return;
            Thread.sleep(50);
        } while(SystemClock.elapsedRealtime()<end);
        throw new AssertionError("Touch cursor did not reach "+expected+": "+movement(store));
    }
    static Bundle run(Context context)throws Exception{
        AdventureStore store=AdventureStore.get(context);Object owner=new Object();store.claimUi(owner);
        // An existing adventure: a fresh installation now waits for its first dialogue.
        check(store.saveUi(owner,"{\"format\":1,\"game\":{\"version\":1},\"mobile\":{\"consumed\":0},\"savedAt\":0}"),"Fixture save failed");store.releaseUi(owner);
        android.content.SharedPreferences prefs=context.getSharedPreferences("steps",0);prefs.edit().putLong("usageMillis",0).putLong("usageBonusActions",0).putLong("lockEpoch",0).commit();
        SharedPreferences touches=TouchService.preferences(context);
        touches.edit().putLong("total",1).commit();
        context.getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("walking","모험 기록",NotificationManager.IMPORTANCE_LOW));
        BackgroundAdventure runner=BackgroundAdventure.get(context);
        runner.request();awaitTouches(runner,store,1);
        // The legacy loader regenerates version-one saves with automatic travel enabled.
        // Use the migrated save to represent a player without an active destination.
        store.claimUi(owner);
        JSONObject stationary=new JSONObject(store.read());
        JSONObject game=stationary.getJSONObject("game");
        game.put("storyTravel",new JSONObject().put("enabled",false));
        game.getJSONObject("kantoWorld").remove("journey");
        game.getJSONObject("mapTravel").put("credit",0).put("bank",6);
        check(store.saveUi(owner,stationary.toString()),"Stationary fixture save failed");
        store.releaseUi(owner);
        touches.edit().putLong("total",9).commit();runner.request();awaitTouches(runner,store,9);
        String before=gameplay(store);touches.edit().putLong("total",10).commit();runner.request();awaitTouches(runner,store,10);check(before.equals(gameplay(store)),"Ten background touches changed battle progress");check(movement(store).getLong("bank")==60,"Idle background touches were not banked: "+movement(store));
        prefs.edit().putLong("usageMillis",19999).commit();runner.request();await(runner,store,0);
        prefs.edit().putLong("usageMillis",20000).commit();runner.request();await(runner,store,20000);check(!new JSONObject(store.read()).getJSONObject("game").isNull("battle"),"No background lock action");
        before=gameplay(store);touches.edit().putLong("total",25).commit();runner.request();awaitTouches(runner,store,25);runner.request();await(runner,store,20000);check(before.equals(gameplay(store)),"Touches advanced a background battle");check(movement(store).getLong("bank")==150,"Battle-time idle touches were lost or replayed");
        prefs.edit().putLong("usageMillis",40000).commit();runner.request();await(runner,store,40000);
        runner.closeWhenIdle();runner.barrier().get(10,TimeUnit.SECONDS);touches.edit().putLong("total",35).commit();runner.request();awaitTouches(runner,store,35);
        prefs.edit().putLong("usageMillis",60000).commit();runner.request();await(runner,store,60000);
        AdventureStore.Snapshot stale=store.backgroundSnapshot();store.claimUi(owner);JSONObject latest=new JSONObject(store.read());latest.getJSONObject("game").put("fixtureMarker","UI retained");check(store.saveUi(owner,latest.toString()),"UI save failed");check(!store.commitBackground(stale,stale.raw),"Background overwrote foreground");
        touches.edit().putLong("total",55).commit();runner.request();await(runner,store,60000);check(touches.getLong("total",-1)==55,"Displayed touch count was lost while UI owned the save");
        String valid=store.read();check(!store.saveUi(owner,"not-json"),"Invalid save accepted");check(valid.equals(store.read()),"Rejected save damaged progress");
        store.releaseUi(owner);check(!store.commitBackground(stale,stale.raw),"Old generation accepted after return");
        touches.edit().putLong("total",65).commit();runner.request();awaitTouches(runner,store,65);touches.edit().putLong("total",75).commit();runner.request();awaitTouches(runner,store,75);
        prefs.edit().putLong("usageMillis",80000).commit();runner.request();await(runner,store,80000);
        check("UI retained".equals(new JSONObject(store.read()).getJSONObject("game").getString("fixtureMarker")),"UI change lost after handoff");
        // An old timestamp must not grant distance, even when enough time has passed.
        store.claimUi(owner);JSONObject daily=new JSONObject(store.read()),account=daily.getJSONObject("game").getJSONObject("mapTravel");
        long dailyAt=System.currentTimeMillis()-2*43200000L-1000,bank=account.getLong("bank");account.put("dailyAt",dailyAt);
        check(store.saveUi(owner,daily.toString()),"Daily fixture save failed");store.releaseUi(owner);before=gameplay(store);
        runner.request();runner.barrier().get(45,TimeUnit.SECONDS);JSONObject paid=new JSONObject(store.read()).getJSONObject("game").getJSONObject("mapTravel");
        check(paid.getLong("bank")==bank&&paid.getLong("dailyAt")==dailyAt,"Old timer changed banked movement");
        check(consumed(store)==80000&&before.equals(gameplay(store)),"Old timer advanced gameplay");
        // A new earned bonus alone must wake the native runner and be spent once.
        prefs.edit().putLong("usageMillis",81000).putLong("usageBonusActions",1).commit();runner.request();await(runner,store,"usageBonusConsumed",1);
        check(consumed(store)==80000&&movement(store).getLong("bank")==bank,"Bonus spent regular time or banked movement");
        before=gameplay(store);runner.request();runner.barrier().get(45,TimeUnit.SECONDS);check(before.equals(gameplay(store)),"Bonus advanced gameplay twice");
        // An exchange alone must wake the runner. Duplicate callbacks must not drain it.
        store.claimUi(owner);
        JSONObject exchanged=new JSONObject(store.read());
        exchanged.getJSONObject("game").getJSONObject("mapTravel").put("bonusActions",10);
        check(store.saveUi(owner,exchanged.toString()),"Exchange fixture save failed");
        store.releaseUi(owner);
        for(long tick:new long[]{81999,82000,82000,82999,83000}){
            prefs.edit().putLong("usageMillis",tick).commit();
            runner.request();runner.barrier().get(45,TimeUnit.SECONDS);
            check(movement(store).getInt("bonusActions")==10-(tick-81000)/1000,"Exchange pacing differs at "+tick);
        }
        check(consumed(store)==80000&&movement(store).getLong("bank")==bank,"Exchange double spent time or movement");
        Bundle result=new Bundle();result.putString("result","passed");result.putInt("backgroundChecks",25);result.putLong("usageConsumed",consumed(store));result.putBoolean("noActivityCreated",!MainActivity.visible);context.getSystemService(NotificationManager.class).cancel(7);runner.closeWhenIdle();runner.barrier().get(10,TimeUnit.SECONDS);return result;
    }
}
