package io.github.bakzzi.pokemonidle;

import android.app.*;
import android.content.*;
import android.os.*;
import android.webkit.WebView;
import org.json.*;
import java.io.*;
import java.lang.reflect.Field;
import java.util.concurrent.*;

/** Runs only from the separately signed test APK on an isolated emulator. */
public final class MobileTest extends Instrumentation {
    private Bundle arguments;
    private MainActivity activity;
    private WebView web;
    private volatile MainActivity resumedActivity;
    @Override public void onCreate(Bundle args){arguments=args;super.onCreate(args);start();}
    private void require(boolean condition,String message){if(!condition)throw new AssertionError(message);}
    private static String shell(UiAutomation automation,String command)throws IOException{
        try(InputStream in=new ParcelFileDescriptor.AutoCloseInputStream(automation.executeShellCommand(command))){
            return new String(in.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8).trim();
        }
    }
    private void awaitCondition(java.util.concurrent.Callable<Boolean> check,String message)throws Exception{
        long deadline=SystemClock.elapsedRealtime()+10000;
        do {
            if(check.call())return;
            Thread.sleep(100);
        } while(SystemClock.elapsedRealtime()<deadline);
        throw new AssertionError(message);
    }
    private void touchNotification(NotificationManager manager,String expected)throws Exception{
        for(int i=0;i<50;i++){if(java.util.Arrays.stream(manager.getActiveNotifications()).anyMatch(n->n.getId()==7&&expected.contentEquals(n.getNotification().extras.getCharSequence(Notification.EXTRA_TEXT,""))))return;Thread.sleep(100);}
        throw new AssertionError("Touch notification did not become: "+expected);
    }
    private String js(String code)throws Exception{
        CountDownLatch done=new CountDownLatch(1);String[] value={null};
        runOnMainSync(()->web.evaluateJavascript(code,result->{value[0]=result;done.countDown();}));
        require(done.await(20,TimeUnit.SECONDS),"JS timeout");return value[0];
    }
    private void waitReady()throws Exception{
        for(int i=0;i<100;i++){if("true".equals(js("typeof game!=='undefined' && !!game && !fatal && document.getElementById('battle').contentDocument.querySelectorAll('#party button').length===6 && document.getElementById('panel').contentDocument.querySelectorAll('.dex-card').length===151")))return;Thread.sleep(200);}
        throw new AssertionError("Game failed to initialize");
    }
    private String readSave()throws Exception{try(InputStream in=new FileInputStream(new File(getTargetContext().getFilesDir(),"adventure.json"));ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[4096];for(int n;(n=in.read(b))!=-1;)out.write(b,0,n);return out.toString("UTF-8");}}
    private void screenshot(String name)throws Exception{
        try(OutputStream out=new FileOutputStream(new File(getTargetContext().getExternalFilesDir(null),name))){getUiAutomation().takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);}
    }
    private String layoutChecks()throws Exception{return layoutChecks("ui-layout.js");}
    private String layoutChecks(String asset)throws Exception{
        try(InputStream in=getContext().getAssets().open(asset);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] bytes=new byte[4096];for(int n;(n=in.read(bytes))!=-1;)out.write(bytes,0,n);js(out.toString("UTF-8"));
        }
        for(int i=0;i<200;i++){
            String error=js("globalThis.layoutError||''");require("\"\"".equals(error),"Layout check: "+error);
            if("true".equals(js("!!globalThis.layoutResult")))return js("JSON.stringify(globalThis.layoutResult)");
            Thread.sleep(100);
        }throw new AssertionError("Layout check timed out");
    }
    private String checkInsets()throws Exception{
        String[] geometry={null};Throwable[] failure={null};
        runOnMainSync(()->{
            try{
            android.view.View parent=(android.view.View)web.getParent();
            android.view.WindowInsets insets=parent.getRootWindowInsets();
            require(insets!=null,"Missing window insets");
            android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars()|android.view.WindowInsets.Type.displayCutout()|android.view.WindowInsets.Type.ime());
            int[] screen=new int[2];parent.getLocationOnScreen(screen);int[] position=new int[2];web.getLocationOnScreen(position);
            require(web.getTop()>=bars.top&&web.getLeft()>=bars.left,"Web content intersects status bar or cutout");
            require(web.getRight()<=parent.getWidth()-bars.right&&web.getBottom()<=parent.getHeight()-bars.bottom,"Web content intersects navigation bar or keyboard");
            require(web.getPaddingTop()==0&&web.getPaddingBottom()==0,"Insets applied twice inside WebView");
            geometry[0]="insets="+bars+", web="+web.getLeft()+","+web.getTop()+","+web.getRight()+","+web.getBottom()+", parent="+parent.getWidth()+"x"+parent.getHeight()+", screen="+position[0]+","+position[1];
            }catch(Throwable e){failure[0]=e;}
        });
        if(failure[0]!=null)throw new AssertionError(failure[0]);
        require("true".equals(js("(()=>{const h=document.querySelector('.app-header').getBoundingClientRect(),b=document.getElementById('settings-open').getBoundingClientRect();return h.top>=0&&b.top>=h.top&&b.bottom<=h.bottom&&b.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth})()")),"Header or settings button is clipped");
        return geometry[0];
    }
    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            if("notification-partner".equals(arguments.getString("mode"))){finish(Activity.RESULT_OK,NotificationPartnerChecks.run(this));return;}
            if("background".equals(arguments.getString("mode"))){finish(Activity.RESULT_OK,BackgroundChecks.run(getTargetContext()));return;}
            if("update-checks".equals(arguments.getString("mode"))){finish(Activity.RESULT_OK,UpdateChecks.run(getTargetContext()));return;}
            if("update-lifecycle".equals(arguments.getString("mode"))){finish(Activity.RESULT_OK,UpdateLifecycleChecks.run(getTargetContext()));return;}
            if("update-battle-preserved".equals(arguments.getString("mode"))){
                JSONObject stored=new JSONObject(readSave());android.content.SharedPreferences p=getTargetContext().getSharedPreferences("verify",0);
                require(stored.getJSONObject("game").toString().equals(p.getString("immediateGame","")),"Update changed the saved battle or party");require(stored.getJSONObject("mobile").getLong("consumed")==p.getLong("immediateConsumed",-1),"Update changed the walking cursor");require(stored.getJSONObject("mobile").getLong("pausedAt")>0,"Update did not save the pause checkpoint");
                result.putLong("installed_code",getTargetContext().getPackageManager().getPackageInfo(getTargetContext().getPackageName(),0).getLongVersionCode());result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("update-checkpoint".equals(arguments.getString("mode"))){
                File file=new File(getTargetContext().getFilesDir(),"adventure.json");require(file.isFile(),"No saved adventure to checkpoint");getTargetContext().getSharedPreferences("verify",0).edit().putString("updateSaveSha",Updater.sha256(file)).commit();result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("update-preserved".equals(arguments.getString("mode"))){
                File file=new File(getTargetContext().getFilesDir(),"adventure.json");String expected=getTargetContext().getSharedPreferences("verify",0).getString("updateSaveSha","");require(!expected.isEmpty()&&expected.equals(Updater.sha256(file)),"Update changed saved adventure");
                result.putLong("installed_code",getTargetContext().getPackageManager().getPackageInfo(getTargetContext().getPackageName(),0).getLongVersionCode());result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("update-live".equals(arguments.getString("mode")))getTargetContext().getSharedPreferences("update",0).edit().putLong("checked",System.currentTimeMillis()).commit();
            activity=(MainActivity)startActivitySync(new Intent(getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            Field field=MainActivity.class.getDeclaredField("web");field.setAccessible(true);web=(WebView)field.get(activity);
            if("inspect".equals(arguments.getString("mode"))){Thread.sleep(5000);result.putString("diagnostic",js("(()=>{try{return JSON.stringify({document:document.readyState,ready:typeof ready,game:typeof game,active:typeof active,phase:typeof active!=='undefined'?active:null,party:document.getElementById('battle')?.contentDocument.querySelectorAll('#party button').length,call:(()=>{try{window.mobileLifecycle(true);return 'ok'}catch(e){return e.stack}})()})}catch(e){return e.stack}})()"));finish(Activity.RESULT_OK,result);return;}
            waitReady();Thread.sleep(1500);
            if("touch-system".equals(arguments.getString("mode"))){
                require(Build.HARDWARE.equals("ranchu"),"Use only an isolated Android emulator");
                Context target=getTargetContext();
                UiAutomation automation=getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
                String oldServices=shell(automation,"settings get secure enabled_accessibility_services");
                String oldEnabled=shell(automation,"settings get secure accessibility_enabled");
                require(oldServices.equals("null")||oldServices.isEmpty(),"Expected an isolated fixture without existing services");
                require(!TouchService.enabled(target),"Touch service should initially be disabled");
                js("document.getElementById('settings-open').click();document.getElementById('accessibility-settings').click()");
                awaitCondition(()->!MainActivity.visible&&shell(automation,"dumpsys activity activities").contains("AccessibilitySettingsActivity"),"Game shortcut did not open Android accessibility settings");
                try {
                    String component=new ComponentName(target,TouchService.class).flattenToShortString();
                    shell(automation,"settings put secure enabled_accessibility_services "+component);
                    shell(automation,"settings put secure accessibility_enabled 1");
                    awaitCondition(()->TouchService.enabled(target),"Android did not enable the touch service");
                    shell(automation,"am start -W -a android.settings.DISPLAY_SETTINGS -f 0x10008000");
                    awaitCondition(()->{
                        var root=automation.getRootInActiveWindow();
                        return root!=null&&"com.android.settings".contentEquals(root.getPackageName())
                            && !root.findAccessibilityNodeInfosByText("Dark theme").isEmpty();
                    },"The external Settings fixture did not open");
                    var bounds=new android.graphics.Rect();
                    var node=automation.getRootInActiveWindow().findAccessibilityNodeInfosByText("Dark theme").get(0);
                    node.getBoundsInScreen(bounds);
                    long before=TouchService.total(target);
                    shell(automation,"input tap "+bounds.centerX()+" "+bounds.centerY());
                    awaitCondition(()->TouchService.total(target)>before,"Interaction in another app was not counted");
                    String explanation="Dark theme uses a black background";
                    awaitCondition(()->{
                        var root=automation.getRootInActiveWindow();
                        return root!=null&&!root.findAccessibilityNodeInfosByText(explanation).isEmpty();
                    },"The non-interactive Settings text did not appear");
                    automation.getRootInActiveWindow().findAccessibilityNodeInfosByText(explanation).get(0).getBoundsInScreen(bounds);
                    long blank=TouchService.total(target);
                    shell(automation,"input tap "+bounds.centerX()+" "+bounds.centerY());
                    Thread.sleep(300);
                    require(TouchService.total(target)==blank,"Touching the non-interactive Settings text was counted");
                    shell(automation,"am start -W -n "+target.getPackageName()+"/.MainActivity");
                    awaitCondition(()->MainActivity.visible&&"true".equals(js("refreshNative();document.getElementById('touch-status').textContent.includes('켜짐')")),"The game did not display enabled after returning from Settings");
                } finally {
                    shell(automation,"settings delete secure enabled_accessibility_services");
                    if(oldEnabled.equals("null"))shell(automation,"settings delete secure accessibility_enabled");
                    else shell(automation,"settings put secure accessibility_enabled "+oldEnabled);
                }
                awaitCondition(()->"true".equals(js("refreshNative();document.getElementById('touch-status').textContent.includes('꺼짐')")),"The game did not display disabled");
                result.putInt("touchSystemChecks",6);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("automatic-trainers".equals(arguments.getString("mode"))){
                int checks=0;
                for(String id:new String[]{"k-forest-1","k-route3-1","k-route11-1"}){
                    String location=id.startsWith("k-forest")?"forest":id.startsWith("k-route3")?"route-3":"route-11";
                    String init="game=new MobileCore.Adventure({},Date.now());game.data.mobileStory.onboarding='done';game.data.mobileStory.scene=null;game.data.kantoStory.mapAt=Date.now();game.data.kantoStory.dexAt=Date.now();game.rivalProgress('rival-brock').state='won';game.data.badges=['brock','misty','surge'];game.data.kantoWorld.location="+JSONObject.quote(location)+";game.data.switchUntil=0;game.nextTick=Date.now();progression=new MobileProgression(game);progression.resume(Date.now());active=true;catchingUp=false;game.data.workTokens=250;game.startAutomaticTrainer("+JSONObject.quote(id)+",Date.now());publish();";
                    require("true".equals(js(init+"game.data.battle?.kantoNode==="+JSONObject.quote(id)+"&&game.presentation()?.mode==='trainer-intro'")),"Automatic trainer did not start: "+id);
                    String portrait="(()=>{const p=document.getElementById('story-portrait'),s=game.presentation(),boss=game.battleBoss();return s?.mode==='trainer-intro'&&s.automatic&&p.dataset.sprite===boss.sprite&&p.src.endsWith('/assets/trainers/battle/'+boss.sprite+'.png')&&p.naturalWidth>0&&!document.getElementById('story-scene').hidden&&document.getElementById('story-next').disabled&&document.getElementById('story-hint').textContent===''&&game.data.battle.turn===0&&game.data.workTokens===0})()";
                    long imageDeadline=SystemClock.elapsedRealtime()+1000;String shown;
                    do{shown=js(portrait);if("true".equals(shown))break;Thread.sleep(50);}while(SystemClock.elapsedRealtime()<imageDeadline);
                    if(!"true".equals(shown))screenshot("automatic-trainer-failed.png");
                    require("true".equals(shown),"Actual WebView trainer sprite missing for "+id+": "+js("JSON.stringify({scene:game.presentation(),boss:game.battleBoss().sprite,sprite:document.getElementById('story-portrait').dataset.sprite,src:document.getElementById('story-portrait').src,width:document.getElementById('story-portrait').naturalWidth,hidden:document.getElementById('story-scene').hidden,disabled:document.getElementById('story-next').disabled,hint:document.getElementById('story-hint').textContent,automaticRenderer:StoryPresentation.create.toString().includes('scene.automatic'),turn:game.data.battle?.turn,work:game.data.workTokens})"));checks++;
                    if(id.equals("k-route3-1"))screenshot("automatic-road-trainer.png");
                    long sendDeadline=SystemClock.elapsedRealtime()+2500;while(!"true".equals(js("game.presentation()?.mode==='sendout'"))&&SystemClock.elapsedRealtime()<sendDeadline)Thread.sleep(50);
                    require("true".equals(js("game.presentation()?.mode==='sendout'&&game.presentation().sprite===game.battleBoss().sprite&&game.data.battle.turn===0")),"Portrait did not precede timed sendout for "+id);checks++;
                    Thread.sleep(3000);
                    require("true".equals(js("game.presentation()===null&&game.data.battle.turn===0&&game.data.workTokens===0&&progression.usageConsumed===0")),"Timed visuals stalled or spent an action for "+id);checks++;
                }
                result.putInt("automaticTrainerChecks",checks);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("touch-live".equals(arguments.getString("mode"))){
                SharedPreferences touches=TouchService.preferences(getTargetContext());
                require(!TouchService.enabled(getTargetContext()),"This fixture needs touch collection disabled");
                touches.edit().putLong("total",0).commit();
                js("game=new MobileCore.Adventure(new MobileCore.Game({},Date.now()).data);game.data.mobileStory.onboarding='done';game.data.mobileStory.scene=null;game.nextTick=0;game.data.switchUntil=0;refreshNative();globalThis.usageBefore=nativeState.usageMillis+3600000;progression=new MobileProgression(game,{usageConsumed:usageBefore});progression.resume(Date.now());active=true;catchingUp=false;save();publish()");
                require("true".equals(js("globalThis.mapBefore=JSON.stringify(game.panelState().kantoWorld.position);game.requestAction('travel',{location:'route-1',position:{x:44,y:92}},Date.now())")),"Map journey was not accepted");
                touches.edit().putLong("total",2999).commit();Thread.sleep(750);
                require("true".equals(js("JSON.stringify(game.panelState().kantoWorld.position)===mapBefore&&game.panelState().kantoWorld.touchProgress.completed===2999")),"Map moved before 3000 touches");
                touches.edit().putLong("total",3000).commit();
                long end=SystemClock.elapsedRealtime()+10000;
                while(!"true".equals(js("JSON.stringify(game.panelState().kantoWorld.position)!==mapBefore"))&&SystemClock.elapsedRealtime()<end)Thread.sleep(100);
                require("true".equals(js("game.panelState().kantoWorld.position.x===44&&game.panelState().kantoWorld.position.y===92&&game.data.mapTravel.credit===0")),"3000 touches did not move exactly one map cell");
                require("true".equals(js("game.data.battle===null&&progression.usageConsumed===usageBefore")),"Touch distance changed battle progress");
                Thread.sleep(850);
                require("true".equals(js("game.data.mapTravel.touchesObserved===3000&&game.data.mapTravel.bank===0")),"Same native count was paid again");
                result.putInt("foregroundMovementChecks",5);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("lock-adventure".equals(arguments.getString("mode"))){
                Application.ActivityLifecycleCallbacks lockLifecycle=new Application.ActivityLifecycleCallbacks(){
                    public void onActivityResumed(Activity a){if(a instanceof MainActivity)resumedActivity=(MainActivity)a;}
                    public void onActivityCreated(Activity a,Bundle b){} public void onActivityStarted(Activity a){}
                    public void onActivityPaused(Activity a){} public void onActivityStopped(Activity a){}
                    public void onActivitySaveInstanceState(Activity a,Bundle b){} public void onActivityDestroyed(Activity a){}
                };
                activity.getApplication().registerActivityLifecycleCallbacks(lockLifecycle);
                require(StepService.instance!=null,"Lock monitor did not start without step permission");
                require(!getTargetContext().getSharedPreferences("steps",0).getBoolean("enabled",false),"Expected sensor-free fixture");
                js("game=new MobileCore.Adventure(new MobileCore.Game({},Date.now()).data);refreshNative();progression=new MobileProgression(game,{usageConsumed:nativeState.usageMillis});progression.resume(Date.now());active=true;save();publish()");
                String unchanged=js("JSON.stringify(game.data)");Thread.sleep(11000);require(unchanged.equals(js("JSON.stringify(game.data)")),"Unlocked foreground generated adventure actions");
                runOnMainSync(()->activity.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
                for(int i=0;i<100&&AdventureStore.get(getTargetContext()).backgroundSnapshot()==null;i++)Thread.sleep(50);
                require(!MainActivity.visible,"App did not leave foreground");long baseline=getTargetContext().getSharedPreferences("steps",0).getLong("usageMillis",0);
                String homeGame=new JSONObject(readSave()).getJSONObject("game").toString();Thread.sleep(11000);
                require(homeGame.equals(new JSONObject(readSave()).getJSONObject("game").toString()),"Using another app generated adventure actions");
                require(baseline==getTargetContext().getSharedPreferences("steps",0).getLong("usageMillis",0),"Unlocked home time was counted");
                try(InputStream cmd=new ParcelFileDescriptor.AutoCloseInputStream(getUiAutomation().executeShellCommand("input keyevent KEYCODE_SLEEP"))){cmd.readAllBytes();}
                BackgroundAdventure runner=BackgroundAdventure.get(getTargetContext());JSONObject lockedSave=null;long end=SystemClock.elapsedRealtime()+45000;
                do{Thread.sleep(500);runner.barrier().get(35,TimeUnit.SECONDS);lockedSave=new JSONObject(readSave());}while(lockedSave.getJSONObject("mobile").optLong("usageConsumed",0)<baseline+20000&&SystemClock.elapsedRealtime()<end);
                require(lockedSave.getJSONObject("mobile").getLong("usageConsumed")>=baseline+20000,"Lock time did not produce a background action");
                require(!lockedSave.getJSONObject("game").isNull("battle"),"Headless lock action did not create an encounter");
                require(lockedSave.getJSONObject("mobile").getLong("consumed")==0,"Time action spent steps");
                try(InputStream cmd=new ParcelFileDescriptor.AutoCloseInputStream(getUiAutomation().executeShellCommand("input keyevent KEYCODE_WAKEUP"))){cmd.readAllBytes();}
                try(InputStream cmd=new ParcelFileDescriptor.AutoCloseInputStream(getUiAutomation().executeShellCommand("wm dismiss-keyguard"))){cmd.readAllBytes();}
                try(InputStream cmd=new ParcelFileDescriptor.AutoCloseInputStream(getUiAutomation().executeShellCommand("am start -W -n io.github.bakzzi.pokemonidle/.MainActivity"))){cmd.readAllBytes();}
                for(int i=0;i<100&&resumedActivity==null;i++)Thread.sleep(50);require(resumedActivity!=null&&MainActivity.visible,"App did not resume after unlock");
                activity=resumedActivity;activity.getApplication().unregisterActivityLifecycleCallbacks(lockLifecycle);web=(WebView)field.get(activity);Thread.sleep(1000);waitReady();
                require("true".equals(js("progression.usageConsumed>=20000&&!catchingUp")),"UI did not reload background lock cursor");
                String afterUnlock=js("JSON.stringify(game.data)");Thread.sleep(11000);require(afterUnlock.equals(js("JSON.stringify(game.data)")),"Wild battle continued while unlocked");
                require("true".equals(js("game.data.mobileStory.rivals['rival-brock'].state='won';game.data.pendingBattle=null;game.data.battle=null;game.newWild(Date.now()-10000);game.nextTick=Date.now();game.data.switchUntil=Date.now();globalThis.pausedFoe=JSON.stringify(game.data.battle.foe);action('challenge',0);true")),"Challenge request failed");
                Thread.sleep(1500);require("true".equals(js("game.data.battle.kind==='trainer'&&JSON.stringify(game.data.suspendedWild.foe)===pausedFoe&&!!game.presentation()")),"Foreground challenge did not suspend wild encounter");
                String beforeRenderer=js("save();JSON.stringify(game.data)");MainActivity oldActivity=activity;resumedActivity=null;
                activity.getApplication().registerActivityLifecycleCallbacks(lockLifecycle);
                runOnMainSync(()->require(web.getWebViewRenderProcess()!=null&&web.getWebViewRenderProcess().terminate(),"Renderer termination fixture failed"));
                for(int i=0;i<200&&(resumedActivity==null||resumedActivity==oldActivity);i++)Thread.sleep(50);
                require(resumedActivity!=null&&resumedActivity!=oldActivity,"Terminated renderer did not recreate the screen");activity=resumedActivity;web=(WebView)field.get(activity);waitReady();
                activity.getApplication().unregisterActivityLifecycleCallbacks(lockLifecycle);
                require(beforeRenderer.equals(js("JSON.stringify(game.data)")),"Renderer recovery lost the saved battle");
                screenshot("lock-adventure.png");result.putInt("lockAdventureChecks",12);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("encounter-bonus".equals(arguments.getString("mode"))){
                result.putString("encounterBonus",layoutChecks("encounter-bonus.js"));result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("battle-visuals".equals(arguments.getString("mode"))){
                result.putString("battleVisuals",layoutChecks("battle-visuals.js"));
                for(String sample:new String[]{"transform-before","transform-morph","transform-after","opponent-transform","substitute","fly-hidden","fly-return","dig-hidden","dig-return"}){
                    js("showBattleSample('"+sample+"')");
                    for(int i=0;i<100&&!js("sampleReady").equals("\""+sample+"\"");i++)Thread.sleep(50);
                    require(js("sampleReady").equals("\""+sample+"\""),"Battle sample did not finish: "+sample);
                    result.putString(sample,js("sampleDiagnostic"));screenshot("battle-"+sample+".png");
                }
                result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("league-portraits".equals(arguments.getString("mode"))){
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("total",0).commit();js("refreshNative()");
                result.putString("portraits",layoutChecks("league-portraits.js"));Thread.sleep(300);screenshot("league-portraits.png");
                js("revealLeaguePortrait().then(()=>globalThis.portraitRevealed=true).catch(e=>globalThis.layoutError=String(e))");
                for(int i=0;i<100&&!"true".equals(js("!!globalThis.portraitRevealed"));i++){require("\"\"".equals(js("globalThis.layoutError||''")),"Champion reveal failed");Thread.sleep(100);}
                require("true".equals(js("!!globalThis.portraitRevealed")),"Champion reveal did not finish");Thread.sleep(1000);screenshot("league-portrait-revealed.png");
                result.putInt("portraitRevealChecks",1);result.putString("geometry",checkInsets());result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("story-expansion".equals(arguments.getString("mode"))){
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("total",0).commit();js("refreshNative()");
                result.putString("expandedStory",layoutChecks("story-expansion.js"));Thread.sleep(400);screenshot("safari-report.png");
                js("previewExpansion('mansion')");Thread.sleep(700);screenshot("mansion-records.png");
                js("previewExpansion('ghost')");Thread.sleep(500);screenshot("tower-ghost.png");
                js("prepareSafariBackground()");
                Application.ActivityLifecycleCallbacks lifecycle=new Application.ActivityLifecycleCallbacks(){
                    public void onActivityResumed(Activity a){if(a instanceof MainActivity)resumedActivity=(MainActivity)a;}
                    public void onActivityCreated(Activity a,Bundle b){} public void onActivityStarted(Activity a){}
                    public void onActivityPaused(Activity a){} public void onActivityStopped(Activity a){}
                    public void onActivitySaveInstanceState(Activity a,Bundle b){} public void onActivityDestroyed(Activity a){}
                };
                activity.getApplication().registerActivityLifecycleCallbacks(lifecycle);
                runOnMainSync(()->activity.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));Thread.sleep(800);require(!MainActivity.visible,"Activity did not pause for Safari");
                AdventureStore safariStore=AdventureStore.get(getTargetContext());for(int i=0;i<100&&safariStore.backgroundSnapshot()==null;i++)Thread.sleep(50);require(safariStore.backgroundSnapshot()!=null,"Safari UI save ownership was not released");
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("usageMillis",3000000).commit();BackgroundAdventure runner=BackgroundAdventure.get(getTargetContext());runner.request();
                long deadline=SystemClock.elapsedRealtime()+45000;JSONObject safariSave;
                do{runner.barrier().get(45,TimeUnit.SECONDS);safariSave=new JSONObject(readSave());if(safariSave.getJSONObject("mobile").getLong("usageConsumed")==3000000)break;Thread.sleep(50);}while(SystemClock.elapsedRealtime()<deadline);
                require(safariSave.getJSONObject("mobile").getLong("usageConsumed")==3000000,"Safari did not consume recorded steps");
                JSONObject safari=safariSave.getJSONObject("game").getJSONObject("mobileStory").getJSONObject("safari");require(safari.isNull("trip"),"Safari did not return in the headless engine");require(safari.getJSONObject("last").getJSONArray("encounters").length()==30,"Safari headless encounters were not persisted");
                try(InputStream launch=new ParcelFileDescriptor.AutoCloseInputStream(getUiAutomation().executeShellCommand("am start -W -n io.github.bakzzi.pokemonidle/.MainActivity"))){String output=new String(launch.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);require(output.contains("Status: ok"),"Safari return launch failed");}
                for(int i=0;i<100&&resumedActivity==null;i++)Thread.sleep(50);require(resumedActivity!=null,"Safari activity did not resume");
                activity=resumedActivity;activity.getApplication().unregisterActivityLifecycleCallbacks(lifecycle);web=(WebView)field.get(activity);waitReady();Thread.sleep(500);
                require("true".equals(js("active=false;progression.usageConsumed===3000000&&!game.data.mobileStory.safari.trip&&game.data.mobileStory.safari.last.encounters.length===30")),"UI did not reload Safari results");
                result.putInt("backgroundSafariChecks",5);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("discovery".equals(arguments.getString("mode"))){
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("total",0).commit();js("refreshNative()");
                result.putString("discovery",layoutChecks("discovery.js"));Thread.sleep(400);screenshot("story-discovery.png");
                result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("company".equals(arguments.getString("mode"))){
                // This scenario seeds fresh progression cursors. Walking fixture
                // totals left by background checks must not start unrelated battles.
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("total",0).commit();js("refreshNative()");
                result.putString("company",layoutChecks("company.js"));Thread.sleep(400);screenshot("company-story.png");
                result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("rescue".equals(arguments.getString("mode"))){
                result.putString("rescue",layoutChecks("rescue.js"));Thread.sleep(400);screenshot("elder-rescue.png");
                result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("rivals".equals(arguments.getString("mode"))){
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("total",0).commit();js("refreshNative()");
                result.putString("rivals",layoutChecks("rivals.js"));Thread.sleep(400);screenshot("rival-challenges.png");
                result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("story".equals(arguments.getString("mode"))){
                result.putString("story",layoutChecks("story.js"));Thread.sleep(400);screenshot("trainer-dialogue.png");
                js("document.getElementById('settings-open').click();document.getElementById('reset-open').click()");Thread.sleep(400);
                require("true".equals(js("(()=>{const d=document.getElementById('reset-confirm'),r=d.getBoundingClientRect();return d.open&&d.textContent.includes('도감·동료·아이템')&&r.top>=0&&r.bottom<=innerHeight})()")),"Reset confirmation is clipped or has incorrect text");screenshot("reset-confirm.png");
                result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("slot-retention".equals(arguments.getString("mode"))){
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("total",0).commit();
                result.putString("slots",layoutChecks("slot-retention.js"));screenshot("slot-retention.png");
                runOnMainSync(()->activity.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));Thread.sleep(800);require(!MainActivity.visible,"Activity did not pause");
                AdventureStore slotStore=AdventureStore.get(getTargetContext());for(int i=0;i<100&&slotStore.backgroundSnapshot()==null;i++)Thread.sleep(50);require(slotStore.backgroundSnapshot()!=null,"UI save ownership was not released");
                long target=new JSONObject(readSave()).getJSONObject("mobile").getLong("usageConsumed")+80000;
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("usageMillis",target).commit();BackgroundAdventure runner=BackgroundAdventure.get(getTargetContext());runner.request();
                long deadline=SystemClock.elapsedRealtime()+45000;JSONObject savedSlots;
                do{runner.barrier().get(45,TimeUnit.SECONDS);savedSlots=new JSONObject(readSave());if(savedSlots.getJSONObject("mobile").getLong("usageConsumed")==target)break;Thread.sleep(50);}while(SystemClock.elapsedRealtime()<deadline);
                require(savedSlots.getJSONObject("mobile").getLong("usageConsumed")==target,"Background fixture did not finish: "+savedSlots.getJSONObject("mobile")+" target="+target);
                require(savedSlots.getJSONObject("game").getJSONArray("slots").isNull(2),"Background refilled slot three");require(savedSlots.getJSONObject("game").getJSONObject("owned").has("1"),"Removed companion was lost");
                // Return through the system launcher identity, like a user opening
                // the app; an app starting itself from the background can be denied.
                try(InputStream launch=new ParcelFileDescriptor.AutoCloseInputStream(getUiAutomation().executeShellCommand("am start -W -n io.github.bakzzi.pokemonidle/.MainActivity"))){String output=new String(launch.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);require(output.contains("Status: ok"),"Fixture launch failed: "+output);}
                for(int i=0;i<100&&!MainActivity.visible;i++)Thread.sleep(50);require(MainActivity.visible,"Fixture did not return to foreground");Thread.sleep(500);
                require("true".equals(js("active=false;game.data.slots[2]===null&&game.data.owned[1]&&document.getElementById('battle').contentDocument.querySelector('#party button[data-slot=\"2\"]').classList.contains('empty')")),"Return restored the removed companion to a slot");
                result.putInt("backgroundAndReturnChecks",4);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("inline-checkpoints".equals(arguments.getString("mode"))){
                result.putString("checkpoints",layoutChecks("inline-checkpoints.js"));screenshot("inline-checkpoints.png");result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("friendship".equals(arguments.getString("mode"))){
                result.putString("friendship",layoutChecks("friendship.js"));screenshot("friendship.png");result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("move-details".equals(arguments.getString("mode"))){
                result.putString("moves",layoutChecks("move-details.js"));screenshot("move-details.png");result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("background-return".equals(arguments.getString("mode"))){
                require("true".equals(js("active=false;progression.pause(Date.now());save();progression.usageConsumed===40&&game.data.fixtureMarker==='UI retained'")),"UI did not load completed background results");
                String current=readSave();JSONObject stale=new JSONObject(current);stale.getJSONObject("mobile").put("consumed",0);Field loaded=MainActivity.class.getDeclaredField("uiLoaded");loaded.setAccessible(true);loaded.set(activity,false);
                require("true".equals(js("Android.save("+JSONObject.quote(stale.toString())+")")),"Unloaded UI save was not ignored");require(current.equals(readSave()),"A timer saved stale UI data before resume reload");js("Android.load()");
                runOnMainSync(()->activity.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));Thread.sleep(800);require(!MainActivity.visible,"Activity did not leave foreground");
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("total",50).commit();BackgroundAdventure runner=BackgroundAdventure.get(getTargetContext());runner.request();runner.barrier().get(45,TimeUnit.SECONDS);
                require(new JSONObject(readSave()).getJSONObject("mobile").getLong("consumed")==50,"No action completed while Activity was paused");
                runOnMainSync(()->getTargetContext().startActivity(new Intent(getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));Thread.sleep(1000);
                require("true".equals(js("progression.usageConsumed===50&&game.data.fixtureMarker==='UI retained'")),"Foreground return lost background progress");
                js("active=false;mobileLifecycle(true,true);active=false");require("true".equals(js("progression.usageConsumed===50")),"Foreground paid walking actions again");
                result.putInt("returnChecks",5);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("update-immediate".equals(arguments.getString("mode"))){
                js("active=false;game=new MobileCore.Adventure({},Date.now());game.data.mobileStory.onboarding='done';game.data.mobileStory.scene=null;progression=new MobileProgression(game);progression.resume(Date.now());game.newWild(Date.now());game.nextTick=Date.now()+60000;game.data.switchUntil=game.nextTick;active=true;catchingUp=false;save()");
                JSONObject before=new JSONObject(readSave());getTargetContext().getSharedPreferences("verify",0).edit().putString("immediateGame",before.getJSONObject("game").toString()).putLong("immediateConsumed",before.getJSONObject("mobile").getLong("consumed")).commit();
                Updater u=Updater.current;File apk=new File(getTargetContext().getCacheDir(),"verify-update.apk");try(InputStream in=getContext().getAssets().open("update.apk");OutputStream out=new FileOutputStream(apk)){byte[] b=new byte[65536];for(int n;(n=in.read(b))!=-1;)out.write(b,0,n);}
                android.content.pm.PackageInfo info=getTargetContext().getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(),0);JSONObject manifest=new JSONObject().put("versionCode",info.getLongVersionCode()).put("bytes",apk.length()).put("sha256",Updater.sha256(apk));u.validate(apk,manifest);
                Field candidate=Updater.class.getDeclaredField("candidate");candidate.setAccessible(true);candidate.set(u,apk);Field expected=Updater.class.getDeclaredField("expected");expected.setAccessible(true);expected.set(u,manifest);
                long started=SystemClock.elapsedRealtime();u.ready=true;while(!u.installing&&u.pending==null&&SystemClock.elapsedRealtime()-started<5000)Thread.sleep(25);
                require(u.installing||u.pending!=null,"App waited for battle completion before installing");result.putLong("installSubmittedMs",SystemClock.elapsedRealtime()-started);require(new JSONObject(readSave()).getJSONObject("game").toString().equals(before.getJSONObject("game").toString()),"An extra battle action ran before update");
                result.putString("result","submitted during active battle");sendStatus(1,result);UpdateChecks.await(u);Thread.sleep(1500);finish(Activity.RESULT_OK,result);return;
            }
            if("pending-ui".equals(arguments.getString("mode"))){
                js("active=false;progression.pause(Date.now());save();back()");
                SharedPreferences touches=TouchService.preferences(getTargetContext());
                touches.edit().putLong("total",12345).putLong("today",234).putString("day",WalkingCounter.dayKey(System.currentTimeMillis(),java.time.ZoneId.systemDefault())).commit();
                require("true".equals(js("refreshNative();document.getElementById('touch-today').textContent==='234회'&&document.getElementById('touch-total').textContent==='12,345회'")),"Touch card is incorrect");
                require("true".equals(js("['battle','panel'].every(id=>!document.getElementById(id).contentDocument.body.textContent.includes('momozzing'))")),"Credits still appear outside Settings");
                require("true".equals(js("document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.walk-card').getBoundingClientRect().right<=innerWidth")),"Touch card overflows");
                js("document.getElementById('settings-open').click()");require("true".equals(js("document.getElementById('settings').querySelector('.credit').checkVisibility()&&document.getElementById('settings').textContent.includes('모모찡 · momozzing')")),"Settings credit missing");js("document.getElementById('settings-close').click()");
                NotificationManager nm=getTargetContext().getSystemService(NotificationManager.class);
                nm.notify(7,StepService.notification(getTargetContext(),TouchService.today(getTargetContext())));
                touchNotification(nm,"오늘 터치 234회");
                touches.edit().putString("day","2000-01-01").commit();
                nm.notify(7,StepService.notification(getTargetContext(),TouchService.today(getTargetContext())));
                touchNotification(nm,"오늘 터치 0회");
                require("true".equals(js("refreshNative();document.getElementById('touch-today').textContent==='0회'&&document.getElementById('touch-total').textContent==='12,345회'")),"Daily rollover is not reflected in the app");
                nm.cancel(7);result.putInt("pendingChecks",7);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("journal".equals(arguments.getString("mode"))){
                js("active=false;game=new MobileCore.Game({},Date.now());game.log('꼬렛 포획!','catch',19);game.data.adventure.totals.wins=12;game.data.adventure.totals.xp=620;game.data.adventure.checkpoint={at:Date.now()+1,totals:{...game.data.adventure.totals}};progression=new MobileProgression(game);save();openPanel('journal')");
                Thread.sleep(400);
                require("true".equals(js("(()=>{const d=document.getElementById('panel').contentDocument;return !d.getElementById('journal').hidden&&!d.getElementById('journal-ack')&&d.getElementById('summary-since').textContent.includes('이번 시즌')&&d.getElementById('summary-stats').textContent.includes('620')&&d.getElementById('summary-highlights').textContent.includes('꼬렛 포획!')})()")),"Season summary or removed button is incorrect");
                screenshot("journal-summary.png");
                js("document.getElementById('panel').contentDocument.querySelector('[data-journal-tab=detail]').click()");
                require("true".equals(js("(()=>{const d=document.getElementById('panel').contentDocument;return !d.getElementById('journal-detail').hidden&&d.getElementById('journal-list').textContent.includes('꼬렛 포획!')})()")),"Detail records lost");
                js("game=new MobileCore.Game(JSON.parse(Android.load()).game,Date.now());progression=new MobileProgression(game);publish()");
                require("true".equals(js("game.panelState().summary.counts.wins===12&&game.panelState().summary.counts.xp===620&&game.panelState().summary.highlights.some(e=>e.text==='꼬렛 포획!')")),"Legacy checkpoint affected reloaded summary");
                result.putInt("journalChecks",3);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("ui-layout".equals(arguments.getString("mode"))){
                result.putString("layout",layoutChecks());result.putString("geometry",checkInsets());screenshot("dex-list.png");
                js("document.getElementById('panel').contentDocument.querySelector('.dex-card[data-id=\"19\"]').click()");Thread.sleep(200);screenshot("dex-detail.png");
                js("openPanel('challenge')");Thread.sleep(200);screenshot("challenge-collapsed.png");
                js("back();document.getElementById('settings-open').click()");
                require("true".equals(js("document.getElementById('accessibility-settings').checkVisibility()&&document.getElementById('touch-status').textContent.includes('꺼짐')")),"Accessibility settings button or state missing");
                screenshot("touch-settings.png");
                result.putInt("touchSettingsChecks",1);result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("update-live".equals(arguments.getString("mode"))){
                js("active=false;progression.pause(Date.now());save();document.getElementById('settings-open').click();document.getElementById('update-check').click()");Updater u=Updater.current;UpdateChecks.await(u);Thread.sleep(400);
                require(u.ready&&!u.status.contains("최신"),"Live newer release was not downloaded: "+u.status);
                require("true".equals(js("document.getElementById('version').textContent==='Android v'+JSON.parse(Android.status()).versionName&&document.getElementById('update-status').textContent===JSON.parse(Android.status()).update")),"UI version or update status differs from installed APK");
                File save=new File(getTargetContext().getFilesDir(),"adventure.json");getTargetContext().getSharedPreferences("verify",0).edit().putString("updateSaveSha",Updater.sha256(save)).commit();
                result.putString("download",u.status);result.putLong("installed_code",u.installedCode);result.putString("result","passed");sendStatus(1,result);
                if("true".equals(arguments.getString("install"))){u.install();UpdateChecks.await(u);result.putString("install_session",u.status);}
                finish(Activity.RESULT_OK,result);return;
            }
            if("insets".equals(arguments.getString("mode"))){
                result.putString("geometry",checkInsets());
                js("document.getElementById('settings-open').click()");
                require("true".equals(js("(()=>{const d=document.getElementById('settings'),r=d.getBoundingClientRect();return d.open&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth})()")),"Settings dialog intersects system UI");
                js("document.getElementById('settings-close').click();openPanel('collection')");
                require("true".equals(js("!document.getElementById('panel-wrap').hidden&&document.getElementById('back').getBoundingClientRect().top>=0")),"Panel back button intersects status bar");
                js("back()");
                File screenshot=new File(getTargetContext().getExternalFilesDir(null),"insets.png");
                try(OutputStream out=new FileOutputStream(screenshot)){getUiAutomation().takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG,100,out);}
                result.putString("screenshot",screenshot.getAbsolutePath());result.putString("result","passed");finish(Activity.RESULT_OK,result);return;
            }
            if("preserved".equals(arguments.getString("mode"))){
                JSONObject save=new JSONObject(readSave());require(save.getJSONObject("mobile").getLong("usageConsumed")>=2000000,"Consumed step cursor lost");require(getTargetContext().getSharedPreferences("verify",0).getString("marker","").equals("preserved"),"Native data lost");result.putString("preserved","passed");
            }else{
                require("true".equals(js("document.getElementById('battle').contentDocument.querySelectorAll('#party button').length===6")),"Party missing");
                require("true".equals(js("document.getElementById('battle').contentDocument.getElementById('hero-image').naturalWidth>0")),"Sprite failed");
                require("true".equals(js("game.data.eventSerial>0")),"Foreground game does not advance");
                js("openPanel('collection')");Thread.sleep(400);
                require("true".equals(js("document.getElementById('panel').contentDocument.querySelectorAll('.dex-card').length===151")),"Dex missing");
                require("true".equals(js("document.getElementById('panel').contentDocument.documentElement.scrollWidth<=document.getElementById('panel').clientWidth+1")),"Horizontal overflow");
                js("openPanel('challenge')");Thread.sleep(300);require("true".equals(js("document.getElementById('panel').contentDocument.querySelectorAll('.badge-slot').length===8")),"Badges missing");
                js("openPanel('daycare')");Thread.sleep(300);require("true".equals(js("!document.getElementById('panel').contentDocument.getElementById('daycare').hidden")),"Bag inaccessible");
                js("back();save()");
                runOnMainSync(()->activity.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
                Thread.sleep(800);String before=readSave();Thread.sleep(1800);require(before.equals(readSave()),"Background grew without activity");
                runOnMainSync(()->getTargetContext().startActivity(new Intent(getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
                Thread.sleep(500);
                require("false".equals(js("Android.save('not-json')")),"Invalid save accepted");
                long target=new JSONObject(readSave()).getJSONObject("mobile").getLong("usageConsumed")+2000000;
                // Feed a recorded total fixture; this is not evidence of real walking.
                getTargetContext().getSharedPreferences("steps",0).edit().putLong("usageMillis",target).commit();js("window.mobileLifecycle(true)");Thread.sleep(2500);
                require("true".equals(js("progression.usageConsumed==="+target)),"Offline steps not processed");
                js("active=false;progression.pause(Date.now());save()");
                JSONObject save=new JSONObject(readSave());require(save.getJSONObject("mobile").getLong("usageConsumed")==target,"Cursor not saved atomically");
                js("window.mobileLifecycle(true)");Thread.sleep(300);require("true".equals(js("progression.usageConsumed==="+target)),"Step replay");
                js("active=false;progression.pause(Date.now());save()");
                getTargetContext().getSharedPreferences("verify",0).edit().putString("marker","preserved").commit();
                result.putString("ui_progression","passed");
                if("update".equals(arguments.getString("mode"))){
                    Updater updater=Updater.current;File apk=new File(getTargetContext().getCacheDir(),"verify-update.apk");
                    try(InputStream in=getContext().getAssets().open("update.apk");OutputStream out=new FileOutputStream(apk)){byte[] b=new byte[65536];for(int n;(n=in.read(b))!=-1;)out.write(b,0,n);}
                    android.content.pm.PackageInfo info=getTargetContext().getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(),0);
                    JSONObject manifest=new JSONObject().put("versionCode",info.getLongVersionCode()).put("bytes",apk.length()).put("sha256",Updater.sha256(apk));
                    JSONObject bad=new JSONObject(manifest.toString()).put("sha256","0".repeat(64));boolean rejected=false;try{updater.validate(apk,bad);}catch(SecurityException expected){rejected=true;}require(rejected,"Corrupt update accepted");require(new JSONObject(readSave()).getJSONObject("mobile").getLong("usageConsumed")==target,"Rejected update damaged save");
                    updater.validate(apk,manifest);
                    Field candidate=Updater.class.getDeclaredField("candidate");candidate.setAccessible(true);candidate.set(updater,apk);
                    Field expected=Updater.class.getDeclaredField("expected");expected.setAccessible(true);expected.set(updater,manifest);
                    updater.ready=true;updater.install();for(int i=0;i<200&&updater.busy;i++)Thread.sleep(50);require(!updater.busy,"Install session timed out");result.putString("update_submitted",updater.status);sendStatus(1,result);
                }
            }
            result.putString("result","passed");finish(Activity.RESULT_OK,result);
        }catch(Throwable e){android.util.Log.e("PokemonTest","Failed",e);result.putString("result","FAILED "+e);finish(Activity.RESULT_CANCELED,result);}
    }
}
