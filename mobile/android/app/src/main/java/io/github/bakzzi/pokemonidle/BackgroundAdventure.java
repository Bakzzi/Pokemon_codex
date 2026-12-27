package io.github.bakzzi.pokemonidle;

import android.content.Context;
import android.os.PowerManager;
import androidx.javascriptengine.JavaScriptSandbox;
import androidx.javascriptengine.JavaScriptIsolate;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.time.ZoneId;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.*;

/** Runs recorded phone use and touch movement without an Activity or WebView. */
final class BackgroundAdventure {
    private static BackgroundAdventure instance;
    static synchronized BackgroundAdventure get(Context c){if(instance==null)instance=new BackgroundAdventure(c.getApplicationContext());return instance;}
    private final Context context;
    private final AdventureStore store;
    private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    private final AtomicBoolean queued=new AtomicBoolean();
    private final AtomicBoolean requested=new AtomicBoolean();
    private JavaScriptSandbox sandbox;
    private JavaScriptIsolate isolate;
    private ScheduledFuture<?> idle;
    volatile boolean busy;
    private BackgroundAdventure(Context c){context=c;store=AdventureStore.get(c);}
    void request(){requested.set(true);if(!queued.compareAndSet(false,true))return;worker.execute(this::drain);}
    private long usage(){return context.getSharedPreferences("steps",0).getLong("usageMillis",0);}
    private long usageBonus(){return context.getSharedPreferences("steps",0).getLong("usageBonusActions",0);}
    private boolean available(JSONObject save){
        JSONObject mobile=save.optJSONObject("mobile"),game=save.optJSONObject("game");
        if(game==null||!StepService.usingPhone(context))return false;
        boolean johto=game.optBoolean("johtoUnlocked")||game.optLong("johtoUnlocked",0)>0;
        JSONObject map=game.optJSONObject(johto?"johtoWorld":"kantoWorld"),distance=game.optJSONObject("mapTravel");
        // Wake the shared engine for a pre-update balance even without new input.
        if(distance!=null&&distance.optLong("bank",0)/Math.max(1,distance.optInt("cellCost",2000))>20)return true;
        // Touch notifications can arrive many times between the one-second service pulses.
        // The engine commits the same active-use timestamp with the debit.
        long total=usage(),mark=mobile==null?-1:mobile.optLong("backgroundMark",-1);
        if((mark<0||total-mark>=1000)&&(distance!=null&&distance.optLong("bonusActions",0)>0
            ||total-(mobile==null?0:mobile.optLong("usageConsumed",0))>=20000
            ||usageBonus()>(mobile==null?0:mobile.optLong("usageBonusConsumed",0))))return true;
        JSONObject trip=map==null?null:map.optJSONObject("journey"),battle=game.optJSONObject("battle");
        if(game.optJSONObject("trainerSequence")!=null||battle!=null&&!battle.optBoolean("activityTrainer")&&(battle.optString("kind").equals("trainer")||!battle.isNull("storyId")))return true;
        if(game.optJSONObject("pendingBattle")!=null||mobile!=null&&(mobile.optBoolean("storyPending")||mobile.optBoolean("battlePending")))return true;
        boolean moving=trip!=null,bankRequested=false;
        JSONArray pending=game.optJSONArray("pendingActions");
        if(pending!=null)for(int i=0;i<pending.length();i++){JSONObject a=pending.optJSONObject(i);if(a!=null&&(a.optString("kind").equals("travel")||a.optString("kind").equals("world-pass"))){moving=true;bankRequested|=a.optBoolean("useBank");}}
        return TouchService.total(context)>(distance==null?0:distance.optLong("touchesObserved",0))
            ||battle!=null&&battle.optBoolean("movementTrainer")
            ||trip!=null&&(trip.optBoolean("bankLeg")||trip.optInt("bankCells")>0)
            ||bankRequested
            ||moving&&distance!=null&&distance.optLong("credit",0)>=distance.optInt("cellCost",2000);
    }
    private void drain(){
        boolean retry=false;PowerManager.WakeLock wake=null;busy=true;requested.set(false);
        try{
            AdventureStore.Snapshot before=store.backgroundSnapshot();
            if(before==null)return;
            JSONObject save=new JSONObject(before.raw);
            if(!available(save))return;
            if(idle!=null)idle.cancel(false);
            wake=context.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"PokemonIdle:adventure");wake.acquire(45000);
            ensureEngine();
            int completed=0;
            for(int batch=0;batch<32;batch++){
                before=store.backgroundSnapshot();if(before==null)break;
                long count=TouchService.total(context),now=System.currentTimeMillis();
                String day=WalkingCounter.dayKey(now,ZoneId.systemDefault());
                String code="MobileBackground.run("+JSONObject.quote(before.raw)+",{touches:"+count+",usageDay:"+JSONObject.quote(day)+",usageMillis:"+usage()+",usageBonusActions:"+usageBonus()+",usageActive:"+StepService.usingPhone(context)+"},"+now+")";
                JSONObject result=new JSONObject(isolate.evaluateJavaScriptAsync(code).get(30,TimeUnit.SECONDS));
                if(result.getInt("used")==0&&!result.optBoolean("changed"))break;
                if(!StepService.usingPhone(context)||!store.commitBackground(before,result.getJSONObject("save").toString()))break;
                completed++;
                context.getSharedPreferences("steps",0).edit().remove("backgroundError").apply();
                // Only movement with no action cost can require another batch.
                if(result.getInt("used")>0||!result.optBoolean("moreMovement"))break;
            }
            AdventureStore.Snapshot remaining=store.backgroundSnapshot();
            if(completed==32&&remaining!=null)retry=available(new JSONObject(remaining.raw));
        }catch(Exception e){closeEngine();context.getSharedPreferences("steps",0).edit().putString("backgroundError","백그라운드 모험이 잠시 멈췄어요. 앱을 열면 기록한 활동으로 이어가요.").apply();android.util.Log.e("PokemonBackground","Adventure action not committed",e);}
        finally{if(wake!=null&&wake.isHeld())wake.release();busy=false;queued.set(false);if(isolate!=null){if(idle!=null)idle.cancel(false);idle=worker.schedule(this::closeEngine,60,TimeUnit.SECONDS);}if(retry||requested.get())request();}
    }
    private String asset(String name)throws IOException{try(InputStream in=context.getAssets().open("web/"+name);ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[65536];for(int n;(n=in.read(b))!=-1;)out.write(b,0,n);return out.toString("UTF-8");}}
    private void ensureEngine()throws Exception{
        if(isolate!=null)return;
        if(!JavaScriptSandbox.isSupported())throw new IllegalStateException("JavaScript sandbox unavailable");
        sandbox=JavaScriptSandbox.createConnectedInstanceAsync(context).get(30,TimeUnit.SECONDS);
        if(!sandbox.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_EVALUATE_WITHOUT_TRANSACTION_LIMIT))throw new IllegalStateException("JavaScript sandbox needs an update");
        isolate=sandbox.createIsolate();
        // The library streams evaluations and results beyond Binder transaction limits.
        isolate.evaluateJavaScriptAsync(asset("game.bundle.js")+"\n;''").get(30,TimeUnit.SECONDS);
        isolate.evaluateJavaScriptAsync(asset("config.js")+"\n"+asset("progression.js")+"\n"+asset("background.js")+"\n;''").get(30,TimeUnit.SECONDS);
    }
    private void closeEngine(){if(idle!=null){idle.cancel(false);idle=null;}if(isolate!=null){isolate.close();isolate=null;}if(sandbox!=null){sandbox.close();sandbox=null;}}
    void closeWhenIdle(){worker.execute(this::closeEngine);}
    Future<?> barrier(){return worker.submit(()->{});}
}
