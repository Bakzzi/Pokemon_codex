package io.github.bakzzi.pokemonidle;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.util.AtomicFile;
import android.webkit.*;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

public final class MainActivity extends Activity {
    static volatile boolean visible;
    static final String ORIGIN="https://game.pokemon.local/";
    private WebView web;
    private AdventureStore adventure;
    private static final Object UNLOADED=new Object();
    private volatile boolean uiLoaded;
    private boolean jsReady;
    private Updater updater;
    private final Handler updateHandler=new Handler(Looper.getMainLooper());
    private final Runnable updatePoll=new Runnable(){@Override public void run(){if(visible&&updater!=null){updater.check(false);updateHandler.postDelayed(this,60000);}}};
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setDecorFitsSystemWindows(false);
        getWindow().setStatusBarColor(0xff17231e);getWindow().setNavigationBarColor(0xff17231e);
        adventure=AdventureStore.get(this);adventure.claimUi(this);updater=new Updater(this);
        FrameLayout safeArea=new FrameLayout(this);safeArea.setBackgroundColor(0xff17231e);
        web=new WebView(this);web.setBackgroundColor(0xff17231e);
        safeArea.addView(web,new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));
        // Inset the WebView's actual bounds. WebView padding does not reliably move HTML.
        // This is the only inset owner, including the keyboard and rotated camera cutouts.
        safeArea.setOnApplyWindowInsetsListener((v,insets)->{
            android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
            v.setPadding(bars.left,bars.top,bars.right,bars.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(safeArea);safeArea.requestApplyInsets();
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(false);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setSupportMultipleWindows(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if(getPreferences(0).getLong("webAssetsVersion",-1)!=updater.installedCode){web.clearCache(true);getPreferences(0).edit().putLong("webAssetsVersion",updater.installedCode).apply();}
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags&android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0);
        web.addJavascriptInterface(new Bridge(),"Android");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){
                // Background renderers may be reclaimed. The atomic native save
                // remains authoritative; never call the dead JS bridge again.
                if(view==web){web=null;jsReady=false;uiLoaded=false;releaseAdventure();}
                if(view.getParent() instanceof ViewGroup)((ViewGroup)view.getParent()).removeView(view);
                view.destroy();
                updateHandler.post(()->{if(!isFinishing()&&!isDestroyed())recreate();});
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                Uri u=r.getUrl();String p=u.getPath();
                if(!"https".equals(u.getScheme())||!"game.pokemon.local".equals(u.getHost())||p==null||p.contains("..")||!r.getMethod().equals("GET"))return denied();
                try{String file=p.equals("/")?"index.html":p.substring(1);String mime=file.endsWith(".js")?"application/javascript":file.endsWith(".css")?"text/css":file.endsWith(".html")?"text/html":file.endsWith(".png")?"image/png":file.endsWith(".gif")?"image/gif":file.endsWith(".svg")?"image/svg+xml":"application/octet-stream";return new WebResourceResponse(mime,"UTF-8",200,"OK",java.util.Map.of("Cache-Control","no-store","X-Content-Type-Options","nosniff"),getAssets().open("web/"+file));}catch(IOException e){return denied();}
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return !r.getUrl().toString().startsWith(ORIGIN);}
        });
        web.setWebChromeClient(new WebChromeClient(){@Override public boolean onConsoleMessage(ConsoleMessage m){if(m.messageLevel()==ConsoleMessage.MessageLevel.ERROR)android.util.Log.e("PokemonWeb",m.message()+" @"+m.lineNumber());return true;}});
        web.loadUrl(ORIGIN);StepService.start(this);updater.check(false);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::handleBack);
    }
    private static WebResourceResponse denied(){return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",java.util.Map.of(),new ByteArrayInputStream(new byte[0]));}
    @Override protected void onResume(){super.onResume();visible=true;UpdateCompletion.dismissNotice(this);uiLoaded=false;adventure.claimUi(this);BackgroundAdventure.get(this).closeWhenIdle();StepService.visibility(true);if(web!=null){web.onResume();if(jsReady)web.evaluateJavascript("window.mobileLifecycle(true,true)",null);}StepService.start(this);if(updater!=null)updater.check(false);updateHandler.removeCallbacks(updatePoll);updateHandler.postDelayed(updatePoll,60000);}
    private void releaseAdventure(){adventure.releaseUi(this);BackgroundAdventure.get(this).request();}
    @Override protected void onPause(){visible=false;updateHandler.removeCallbacks(updatePoll);StepService.visibility(false);WebView paused=web;if(jsReady&&paused!=null)paused.evaluateJavascript("window.mobileLifecycle(false)",value->{if(!visible){if(web==paused)paused.onPause();releaseAdventure();}});else{if(paused!=null)paused.onPause();releaseAdventure();}super.onPause();}
    @Override protected void onDestroy(){updateHandler.removeCallbacks(updatePoll);releaseAdventure();if(web!=null){web.removeJavascriptInterface("Android");web.destroy();}super.onDestroy();}
    private void handleBack(){if(web!=null)web.evaluateJavascript("window.mobileBack&&window.mobileBack()",value->{if(!"true".equals(value))moveTaskToBack(true);});}
    // API 31-32 use this fallback. API 33+ registers the platform predictive-back API above.
    @android.annotation.SuppressLint("GestureBackNavigation") @SuppressWarnings("deprecation") @Override public void onBackPressed(){handleBack();}
    private synchronized String readSave(){
        String raw=adventure.read();uiLoaded=true;return raw;
    }
    private synchronized boolean writeSave(String text){
        return adventure.saveUi(uiLoaded?this:UNLOADED,text);
    }
    public final class Bridge {
        @JavascriptInterface public String load(){return readSave();}
        @JavascriptInterface public boolean save(String text){return writeSave(text);}
        @JavascriptInterface public boolean foreground(){return visible;}
        @JavascriptInterface public String dailyHistory(){return DailyHistoryStore.read(MainActivity.this);}
        @JavascriptInterface public void ready(){runOnUiThread(()->{if(web!=null){jsReady=true;web.evaluateJavascript("window.mobileLifecycle("+visible+",true)",null);}});}
        @JavascriptInterface public String status(){
            StepService.sampleUsage();
            SharedPreferences p=getSharedPreferences("steps",MODE_PRIVATE);
            try {
                return new JSONObject()
                    .put("touches",TouchService.total(MainActivity.this)).put("todayTouches",TouchService.today(MainActivity.this))
                    .put("monthlyTouches",TouchService.monthly(MainActivity.this)).put("touchTracking",TouchService.enabled(MainActivity.this))
                    .put("lockMillis",p.getLong("lockMillis",0)).put("lockEpoch",p.getLong("lockEpoch",0))
                    .put("usageMillis",p.getLong("usageMillis",0)).put("usageBonusActions",p.getLong("usageBonusActions",0)).put("usageActive",StepService.usingPhone(MainActivity.this))
                    .put("usageTodayMillis",StepService.usageToday(MainActivity.this)).put("usageMonthlyMillis",StepService.usageMonthly(MainActivity.this))
                    .put("monitorError",p.getString("monitorError","")).put("backgroundError",p.getString("backgroundError",""))
                    .put("versionName",updater.installedName).put("versionCode",updater.installedCode)
                    .put("updateChecking",updater.busy).put("update",updater.status).put("updateReady",updater.ready)
                    .put("installing",updater.installing).put("pendingInstall",updater.pending!=null)
                    .put("canInstall",getPackageManager().canRequestPackageInstalls()).toString();
            } catch(JSONException e){throw new IllegalStateException(e);}
        }
        @JavascriptInterface public void openAccessibilitySettings(){
            openSettings(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS),"휴대폰 설정에서 접근성 메뉴를 열어 주세요.");
        }
        @JavascriptInterface public void openTouchAppInfo(){
            Intent intent=new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.fromParts("package",getPackageName(),null));
            openSettings(intent,"휴대폰 설정의 애플리케이션 목록에서 포켓몬 작은 모험을 열어 주세요.");
        }
        private void openSettings(Intent intent,String fallback){
            runOnUiThread(()->{
                try { startActivity(intent); }
                catch (ActivityNotFoundException | SecurityException e) {
                    android.widget.Toast.makeText(MainActivity.this,fallback,android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }
        @JavascriptInterface public void allowUpdates(){runOnUiThread(()->startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName()))));}
        @JavascriptInterface public void checkUpdate(){updater.check(true);}
        @JavascriptInterface public void installUpdate(){updater.install();}
        @JavascriptInterface public void confirmUpdate(){runOnUiThread(()->{if(updater.pending!=null){startActivity(updater.pending);updater.pending=null;}});}
        @JavascriptInterface public void reportError(String message){android.util.Log.e("PokemonWeb",message);}
    }
}
