import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, BrainCircuit,
  CheckCircle2, ChevronDown, Cloud, Download, Gauge, LayoutDashboard,
  Menu, RefreshCw, Settings2, ShieldCheck, Thermometer, Wifi, X,
  RadioTower, Clock3, Cpu, Zap, Database, SlidersHorizontal
} from "lucide-react";
import {
  Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis, ReferenceLine
} from "recharts";

const FIELD_NAMES = [
  "Temperature_C", "AI_Class_Code", "AI_Confidence", "Accel_X",
  "Accel_Y", "Accel_Z", "System_State_Code", "Uptime_Seconds"
];
const CLASS_NAMES = {0:"Still",1:"Handling",2:"Vibration",3:"Unknown"};
const STATE_NAMES = {0:"Normal",1:"Handling",2:"Warning",3:"Sensor check",4:"AI check"};
const fmtTime = (v) => new Date(v).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"});
const n = (v) => v === null || v === undefined || v === "" ? null : Number(v);
const safeFixed = (v, d=2) => Number.isFinite(v) ? v.toFixed(d) : "—";

function App() {
  const [channel, setChannel] = useState("");
  const [readKey, setReadKey] = useState("");
  const [connected, setConnected] = useState(false);
  const [feeds, setFeeds] = useState([]);
  const [channelInfo, setChannelInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [page, setPage] = useState("Overview");
  const [range, setRange] = useState(100);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [mobileNav, setMobileNav] = useState(false);

  const fetchData = useCallback(async (quiet=false) => {
    if (!channel.trim()) { setError("Enter your ThingSpeak Channel ID in Settings."); return; }
    if (!quiet) setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({results:String(range)});
      if (readKey.trim()) params.set("api_key", readKey.trim());
      const url = `https://api.thingspeak.com/channels/${encodeURIComponent(channel.trim())}/feeds.json?${params}`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`ThingSpeak returned HTTP ${response.status}`);
      const json = await response.json();
      if (!json.feeds) throw new Error("No feed data returned. Check the Channel ID and Read API Key.");
      const mapped = json.feeds.map((f) => ({
        ...f,
        created_at: f.created_at,
        time: fmtTime(f.created_at),
        temperature: n(f.field1),
        classCode: n(f.field2),
        confidence: n(f.field3),
        ax: n(f.field4), ay: n(f.field5), az: n(f.field6),
        stateCode: n(f.field7), uptime: n(f.field8)
      }));
      setFeeds(mapped);
      setChannelInfo(json.channel || null);
      setLastUpdated(new Date());
      setConnected(true);
    } catch (e) {
      setConnected(false);
      setError(e.message || "Unable to reach ThingSpeak.");
    } finally {
      setLoading(false);
    }
  }, [channel, readKey, range]);

  useEffect(() => {
    if (!connected || !autoRefresh) return;
    const timer = setInterval(() => fetchData(true), 20000);
    return () => clearInterval(timer);
  }, [connected, autoRefresh, fetchData]);

  const latest = feeds.at(-1) || {};
  const previous = feeds.at(-2) || {};
  const className = CLASS_NAMES[latest.classCode] || "No data";
  const stateName = STATE_NAMES[latest.stateCode] || "Unknown";
  const temp = latest.temperature;
  const confidence = latest.confidence;
  const cloudAge = lastUpdated ? Math.round((Date.now()-lastUpdated.getTime())/1000) : null;
  const isStale = cloudAge !== null && cloudAge > 90;
  const hasData = feeds.length > 0;
  const classCounts = useMemo(() => feeds.reduce((a,f) => {
    const k = CLASS_NAMES[f.classCode] || "Unknown"; a[k]=(a[k]||0)+1; return a;
  }, {}), [feeds]);
  const vibrationEvents = (classCounts.Vibration || 0);
  const tempDelta = temp !== null && previous.temperature !== null && previous.temperature !== undefined
    ? temp - previous.temperature : null;

  const exportCsv = () => {
    const headers = ["created_at", ...FIELD_NAMES];
    const rows = feeds.map(f => [f.created_at, f.field1, f.field2, f.field3, f.field4, f.field5, f.field6, f.field7, f.field8]);
    const csv = [headers, ...rows].map(r => r.map(x => `"${String(x ?? "").replaceAll('"','""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], {type:"text/csv;charset=utf-8"});
    const a = document.createElement("a"); a.href=URL.createObjectURL(blob); a.download="sentinel-history.csv"; a.click(); URL.revokeObjectURL(a.href);
  };

  const nav = [
    {name:"Overview",icon:LayoutDashboard},
    {name:"Sensors",icon:Activity},
    {name:"AI Insights",icon:BrainCircuit},
    {name:"History",icon:Database},
    {name:"Settings",icon:Settings2}
  ];

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? "mobile-open" : ""}`}>
      <div className="brand">
        <div className="brand-mark"><ShieldCheck size={22}/></div>
        <div><div className="brand-name">SENTINEL</div><div className="brand-sub">CONTROL CENTER</div></div>
        <button className="icon-btn mobile-close" onClick={()=>setMobileNav(false)}><X size={18}/></button>
      </div>
      <div className="workspace-label">WORKSPACE</div>
      <div className="device-switch"><div className="device-dot"/><div className="device-text"><b>Sentinel Device 01</b><span>Machine monitoring</span></div><ChevronDown size={15}/></div>
      <div className="nav-label">MONITORING</div>
      <nav>{nav.map(item => <button key={item.name} onClick={()=>{setPage(item.name);setMobileNav(false)}} className={`nav-item ${page===item.name?"active":""}`}><item.icon size={18}/><span>{item.name}</span>{item.name==="AI Insights" && <span className="nav-pill">AI</span>}</button>)}</nav>
      <div className="sidebar-bottom">
        <div className="connection-card">
          <div className="connection-top"><span className={`status-dot ${connected&&!isStale?"green":"muted"}`}/><b>{connected&&!isStale?"Cloud connected":"Not connected"}</b></div>
          <p>{connected ? `Channel ${channel}` : "Connect your ThingSpeak channel to view live telemetry."}</p>
          <button onClick={()=>setPage("Settings")} className="text-link">Configure connection <ArrowUpRight size={13}/></button>
        </div>
        <div className="profile"><div className="avatar">S</div><div><b>Sentinel System</b><span>IoT monitoring platform</span></div></div>
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <button className="icon-btn menu-btn" onClick={()=>setMobileNav(true)}><Menu size={20}/></button>
        <div className="breadcrumb">Workspace <span>/</span> <b>{page}</b></div>
        <div className="top-actions">
          <div className={`live-indicator ${connected&&!isStale?"online":""}`}><span/> {connected&&!isStale?"LIVE DATA":"OFFLINE"}</div>
          <button className="icon-btn" title="Refresh data" onClick={()=>fetchData()} disabled={loading}><RefreshCw size={17} className={loading?"spin":""}/></button>
          <button className="primary-btn small" onClick={()=>setPage("Settings")}><SlidersHorizontal size={15}/> Configure</button>
        </div>
      </header>

      <div className="content">
        <div className="page-heading">
          <div><div className="eyebrow">MACHINE CONDITION INTELLIGENCE</div><h1>{page}</h1><p>{page==="Overview"?"A real-time view of your equipment's condition and sensor health.":page==="Sensors"?"Inspect the latest telemetry from every connected sensor field.":page==="AI Insights"?"Understand the Edge Impulse model's predictions and confidence.":page==="History"?"Explore and export your recorded machine-condition history.":"Connect and configure your Sentinel cloud data source."}</p></div>
          <div className="heading-meta"><span className="meta-label">LAST CLOUD SYNC</span><b>{lastUpdated?lastUpdated.toLocaleTimeString():"—"}</b><span className="meta-sub">{lastUpdated?"Updates every 20 seconds when auto-refresh is enabled":"Waiting for connection"}</span></div>
        </div>

        {!connected && <div className="connect-banner"><div className="banner-icon"><Cloud size={22}/></div><div><b>Connect your ThingSpeak channel</b><p>Enter your Channel ID and Read API Key in Settings to load actual device readings. No demo data is shown.</p></div><button className="primary-btn" onClick={()=>setPage("Settings")}>Connect device <ArrowUpRight size={15}/></button></div>}
        {error && <div className="error-banner"><AlertTriangle size={17}/><span>{error}</span><button onClick={()=>setError("")}><X size={15}/></button></div>}

        {page==="Settings" ? <SettingsPage channel={channel} setChannel={setChannel} readKey={readKey} setReadKey={setReadKey} range={range} setRange={setRange} autoRefresh={autoRefresh} setAutoRefresh={setAutoRefresh} fetchData={fetchData} loading={loading} connected={connected}/> :
        <>
          <div className="section-row"><div><h2>{page==="Overview"?"System overview":page==="Sensors"?"Sensor telemetry":page==="AI Insights"?"AI model status":"Historical records"}</h2><span className="section-sub">{hasData?`${feeds.length} records loaded from ThingSpeak`:"Connect to load live records"}</span></div><div className="section-actions"><select value={range} onChange={e=>setRange(Number(e.target.value))} className="select-control"><option value="30">Last 30 records</option><option value="100">Last 100 records</option><option value="500">Last 500 records</option><option value="8000">Last 8000 records</option></select><button className="outline-btn" onClick={exportCsv} disabled={!hasData}><Download size={15}/> Export CSV</button></div></div>

          {page==="Overview" && <>
            <div className="status-panel">
              <div className="status-main"><div className="status-icon"><ShieldCheck size={24}/></div><div><span className="eyebrow">CURRENT SYSTEM STATE</span><h2>{hasData?stateName.toUpperCase():"AWAITING DATA"}</h2><p>{hasData?`Latest AI classification: ${className.toLowerCase()}`:"Connect ThingSpeak to retrieve the latest condition."}</p></div></div>
              <div className="status-right"><span className={`status-chip ${hasData&&latest.stateCode===0?"good":hasData?"caution":""}`}><span/>{hasData?(latest.stateCode===0?"System checks normal":"Review state"): "No status"}</span><small>{latest.created_at?`Record: ${new Date(latest.created_at).toLocaleString()}`:"—"}</small></div>
            </div>
            <div className="metric-grid">
              <Metric icon={Thermometer} label="TEMPERATURE" value={safeFixed(temp)} unit="°C" detail={tempDelta===null?"Latest sensor reading":`${tempDelta>=0?"+":""}${safeFixed(tempDelta)} °C vs previous`} tone="blue"/>
              <Metric icon={BrainCircuit} label="AI CLASSIFICATION" value={hasData?className:"—"} unit="" detail="Edge Impulse prediction" tone="purple"/>
              <Metric icon={Gauge} label="MODEL CONFIDENCE" value={confidence===null?"—":safeFixed(confidence*100,1)} unit={confidence===null?"":"%"} detail="Model confidence, not fault probability" tone="green"/>
              <Metric icon={Zap} label="VIBRATION RECORDS" value={String(vibrationEvents)} unit="" detail={`Of ${feeds.length} loaded records`} tone="amber"/>
            </div>
            <div className="two-col">
              <Panel title="Temperature trend" subtitle="DS18B20 · °C" badge="FIELD 1"><TrendChart data={feeds} dataKey="temperature" color="#64a9ff" unit=" °C"/></Panel>
              <Panel title="AI classification timeline" subtitle="Edge Impulse · class code" badge="FIELD 2"><ClassChart data={feeds}/><div className="legend-row"><span><i className="legend-dot green-bg"/>0 Still</span><span><i className="legend-dot blue-bg"/>1 Handling</span><span><i className="legend-dot amber-bg"/>2 Vibration</span></div></Panel>
            </div>
            <div className="two-col">
              <Panel title="Acceleration snapshot" subtitle="MPU6050 · m/s²" badge="FIELDS 4–6"><AccelerationChart data={feeds}/><div className="chart-note">Latest sample per inference window; not a full vibration waveform.</div></Panel>
              <Panel title="AI confidence" subtitle="Classifier output · 0–1" badge="FIELD 3"><TrendChart data={feeds} dataKey="confidence" color="#b48aff" domain={[0,1]} unit=""/></Panel>
            </div>
            <div className="bottom-grid">
              <Panel title="Sensor & cloud health" subtitle="Latest reported status"><HealthRow icon={Cpu} label="ESP32 telemetry" value={hasData?"Receiving data":"No data"} ok={hasData}/><HealthRow icon={RadioTower} label="MPU6050" value={hasData?"Data fields present":"Awaiting data"} ok={hasData&&latest.ax!==null}/><HealthRow icon={Thermometer} label="DS18B20" value={temp!==null?"Reading available":"No temperature"} ok={temp!==null}/><HealthRow icon={Cloud} label="ThingSpeak cloud" value={connected&&!isStale?"Connected":connected?"Data may be stale":"Disconnected"} ok={connected&&!isStale}/></Panel>
              <Panel title="Recent records" subtitle="Latest cloud entries"><div className="record-list">{feeds.slice(-5).reverse().map((f,i)=><div className="record" key={f.entry_id||i}><div className="record-mark"><Activity size={15}/></div><div className="record-info"><b>{CLASS_NAMES[f.classCode]||"Unknown"} detected</b><span>{new Date(f.created_at).toLocaleString()}</span></div><strong>{f.confidence===null?"—":safeFixed(f.confidence*100,1)+"%"}</strong></div>)}{!hasData&&<Empty text="No records available yet."/>}</div></Panel>
            </div>
          </>}

          {page==="Sensors" && <><div className="metric-grid"><Metric icon={Thermometer} label="TEMPERATURE" value={safeFixed(temp)} unit="°C" detail="DS18B20 · Field 1" tone="blue"/><Metric icon={Activity} label="ACCELERATION X" value={safeFixed(latest.ax)} unit="m/s²" detail="MPU6050 · Field 4" tone="purple"/><Metric icon={Activity} label="ACCELERATION Y" value={safeFixed(latest.ay)} unit="m/s²" detail="MPU6050 · Field 5" tone="green"/><Metric icon={Activity} label="ACCELERATION Z" value={safeFixed(latest.az)} unit="m/s²" detail="MPU6050 · Field 6" tone="amber"/></div><div className="two-col"><Panel title="Temperature history" subtitle="DS18B20"><TrendChart data={feeds} dataKey="temperature" color="#64a9ff" unit=" °C"/></Panel><Panel title="Three-axis acceleration" subtitle="MPU6050"><AccelerationChart data={feeds}/></Panel></div><Panel title="Latest sensor payload" subtitle="Raw values received from ThingSpeak"><DataTable feeds={feeds.slice(-12).reverse()}/></Panel></>}

          {page==="AI Insights" && <><div className="ai-hero"><div className="ai-symbol"><BrainCircuit size={30}/></div><div><span className="eyebrow">EDGE IMPULSE CLASSIFIER</span><h2>{hasData?className:"Awaiting prediction"}</h2><p>Classification is performed locally on the ESP32; ThingSpeak stores the reported result.</p></div><div className="confidence-ring" style={{"--p":`${Math.max(0,Math.min(100,(confidence||0)*100))}%`}}><b>{confidence===null?"—":safeFixed(confidence*100,1)+"%"}</b><span>confidence</span></div></div><div className="metric-grid three"><Metric icon={BrainCircuit} label="LATEST CLASS" value={className} detail="Field 2" tone="purple"/><Metric icon={Gauge} label="CONFIDENCE" value={confidence===null?"—":safeFixed(confidence*100,1)+"%"} detail="Field 3" tone="green"/><Metric icon={Activity} label="VIBRATION LABELS" value={String(vibrationEvents)} detail="Loaded records classified as vibration" tone="amber"/></div><div className="two-col"><Panel title="Classification history" subtitle="Encoded labels over time"><ClassChart data={feeds}/><div className="legend-row"><span>0 Still</span><span>1 Handling</span><span>2 Vibration</span><span>3 Unknown</span></div></Panel><Panel title="Confidence over time" subtitle="Classifier confidence"><TrendChart data={feeds} dataKey="confidence" color="#b48aff" domain={[0,1]}/></Panel></div><div className="notice"><AlertTriangle size={17}/><div><b>Interpretation note</b><p>Confidence is the model's score for its selected class. It is not a calibrated probability of equipment failure. The current class labels describe stillness, handling and vibration—not a validated machine-health diagnosis.</p></div></div></>}

          {page==="History" && <><div className="metric-grid three"><Metric icon={Database} label="RECORDS LOADED" value={String(feeds.length)} detail="Current selected result window" tone="blue"/><Metric icon={Zap} label="VIBRATION LABELS" value={String(vibrationEvents)} detail="Class code 2" tone="amber"/><Metric icon={Clock3} label="LATEST UPTIME" value={latest.uptime===null?"—":safeFixed(latest.uptime,0)} unit="s" detail="ESP32 uptime field" tone="green"/></div><Panel title="Recorded telemetry" subtitle="Newest records first"><DataTable feeds={feeds.slice().reverse()}/></Panel><div className="export-row"><div><b>Need to analyse the data further?</b><span>Export the selected records and inspect them in Python, Excel or another analysis tool.</span></div><button className="primary-btn" onClick={exportCsv} disabled={!hasData}><Download size={16}/> Download CSV</button></div></>}
        </>}
        <footer className="footer"><span> SENTINEL CONTROL CENTER <i/> LOCAL AI · CLOUD TELEMETRY</span><span>Data source: ThingSpeak REST API</span></footer>
      </div>
    </main>
  </div>;
}

function Metric({icon:Icon,label,value,unit,detail,tone}) {
  return <div className="metric-card"><div className={`metric-icon ${tone}`}><Icon size={18}/></div><span className="metric-label">{label}</span><div className="metric-value">{value}<small>{unit}</small></div><div className="metric-detail">{detail}</div></div>;
}
function Panel({title,subtitle,badge,children}) {
  return <section className="panel"><div className="panel-head"><div><h3>{title}</h3><p>{subtitle}</p></div>{badge&&<span className="field-badge">{badge}</span>}</div><div className="panel-body">{children}</div></section>;
}
function Empty({text}) { return <div className="empty">{text}</div>; }
function ChartTooltip({active,payload,label}) {
  if (!active||!payload?.length) return null;
  return <div className="chart-tooltip"><b>{label}</b>{payload.map((p,i)=><div key={i}><i style={{background:p.color}}/>{p.name}: {typeof p.value==="number"?p.value.toFixed(3):p.value}</div>)}</div>;
}
function TrendChart({data,dataKey,color,domain,unit=""}) {
  const rows=data.filter(d=>d[dataKey]!==null).map(d=>({...d,plotTime:fmtTime(d.created_at)}));
  if(!rows.length) return <Empty text="Waiting for readings from this field." />;
  return <div className="chart-wrap"><ResponsiveContainer width="100%" height={225}><AreaChart data={rows} margin={{top:10,right:8,left:-18,bottom:0}}><defs><linearGradient id={`grad-${dataKey}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.22}/><stop offset="100%" stopColor={color} stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#202b3d" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="plotTime" tick={{fill:"#718096",fontSize:10}} axisLine={false} tickLine={false} minTickGap={28}/><YAxis domain={domain||["auto","auto"]} tick={{fill:"#718096",fontSize:10}} axisLine={false} tickLine={false}/><Tooltip content={<ChartTooltip/>}/><Area type="monotone" dataKey={dataKey} name={dataKey} stroke={color} strokeWidth={2} fill={`url(#grad-${dataKey})`} connectNulls={false} dot={false}/></AreaChart></ResponsiveContainer></div>;
}
function ClassChart({data}) {
  const rows=data.filter(d=>d.classCode!==null).map(d=>({...d,plotTime:fmtTime(d.created_at)}));
  if(!rows.length) return <Empty text="Waiting for AI classification records." />;
  return <div className="chart-wrap"><ResponsiveContainer width="100%" height={225}><LineChart data={rows} margin={{top:10,right:8,left:-18,bottom:0}}><CartesianGrid stroke="#202b3d" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="plotTime" tick={{fill:"#718096",fontSize:10}} axisLine={false} tickLine={false} minTickGap={28}/><YAxis domain={[0,3]} ticks={[0,1,2,3]} tickFormatter={v=>({0:"Still",1:"Handle",2:"Vibe",3:"Unknown"}[v])} tick={{fill:"#718096",fontSize:9}} axisLine={false} tickLine={false} width={52}/><Tooltip content={<ChartTooltip/>}/><Line type="stepAfter" dataKey="classCode" name="Class code" stroke="#61d6b0" strokeWidth={2} dot={false}/></LineChart></ResponsiveContainer></div>;
}
function AccelerationChart({data}) {
  const rows=data.filter(d=>d.ax!==null||d.ay!==null||d.az!==null).map(d=>({...d,plotTime:fmtTime(d.created_at)}));
  if(!rows.length) return <Empty text="Waiting for acceleration readings." />;
  return <div className="chart-wrap"><ResponsiveContainer width="100%" height={225}><LineChart data={rows} margin={{top:10,right:8,left:-18,bottom:0}}><CartesianGrid stroke="#202b3d" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="plotTime" tick={{fill:"#718096",fontSize:10}} axisLine={false} tickLine={false} minTickGap={28}/><YAxis tick={{fill:"#718096",fontSize:10}} axisLine={false} tickLine={false}/><Tooltip content={<ChartTooltip/>}/><Line type="monotone" dataKey="ax" name="X" stroke="#64a9ff" dot={false} strokeWidth={1.8}/><Line type="monotone" dataKey="ay" name="Y" stroke="#b48aff" dot={false} strokeWidth={1.8}/><Line type="monotone" dataKey="az" name="Z" stroke="#f6b85d" dot={false} strokeWidth={1.8}/></LineChart></ResponsiveContainer></div>;
}
function HealthRow({icon:Icon,label,value,ok}) { return <div className="health-row"><div className="health-label"><Icon size={16}/>{label}</div><span className={`health-value ${ok?"ok":""}`}><i/>{value}</span></div>; }
function DataTable({feeds}) {
  if(!feeds.length) return <Empty text="No records available for this selection." />;
  return <div className="table-scroll"><table><thead><tr><th>Timestamp</th><th>Temperature</th><th>AI class</th><th>Confidence</th><th>Accel X</th><th>Accel Y</th><th>Accel Z</th><th>State</th><th>Uptime</th></tr></thead><tbody>{feeds.map((f,i)=><tr key={f.entry_id||i}><td>{new Date(f.created_at).toLocaleString()}</td><td>{safeFixed(f.temperature)} °C</td><td><span className="table-tag">{CLASS_NAMES[f.classCode]||"—"}</span></td><td>{f.confidence===null?"—":safeFixed(f.confidence*100,1)+"%"}</td><td>{safeFixed(f.ax)}</td><td>{safeFixed(f.ay)}</td><td>{safeFixed(f.az)}</td><td>{STATE_NAMES[f.stateCode]||"—"}</td><td>{f.uptime===null?"—":safeFixed(f.uptime,0)+" s"}</td></tr>)}</tbody></table></div>;
}
function SettingsPage({channel,setChannel,readKey,setReadKey,range,setRange,autoRefresh,setAutoRefresh,fetchData,loading,connected}) {
  const [showKey,setShowKey] = useState(false);
  return <div className="settings-layout">
    <Panel title="ThingSpeak connection" subtitle="Connect Sentinel to your cloud channel">
      <div className="form-grid"><label>Channel ID<input value={channel} onChange={e=>setChannel(e.target.value)} placeholder="e.g. 1234567"/></label><label>Read API Key <div className="input-with-action"><input type={showKey?"text":"password"} value={readKey} onChange={e=>setReadKey(e.target.value)} placeholder="Enter channel Read API Key"/><button onClick={()=>setShowKey(!showKey)}>{showKey?"Hide":"Show"}</button></div></label></div>
      <div className="form-note"><ShieldCheck size={16}/> The key is held only in this browser tab's React state. It is not saved to a server or local storage. Use a Read API Key, never the Write API Key.</div>
      <div className="settings-actions"><button className="primary-btn" onClick={()=>fetchData()} disabled={loading}>{loading?<RefreshCw className="spin" size={16}/>:<Cloud size={16}/>} {loading?"Connecting…":"Connect & load data"}</button><span className={`connection-result ${connected?"ok":""}`}>{connected?"Channel data loaded":"Not connected"}</span></div>
    </Panel>
    <Panel title="Data preferences" subtitle="Control how the dashboard retrieves telemetry">
      <div className="setting-row"><div><b>Automatic refresh</b><span>Poll ThingSpeak every 20 seconds while connected.</span></div><button className={`toggle ${autoRefresh?"on":""}`} onClick={()=>setAutoRefresh(!autoRefresh)} aria-label="Toggle automatic refresh"><i/></button></div>
      <div className="setting-row"><div><b>History window</b><span>Number of latest records to request from ThingSpeak.</span></div><select className="select-control" value={range} onChange={e=>setRange(Number(e.target.value))}><option value="30">30 records</option><option value="100">100 records</option><option value="500">500 records</option><option value="8000">8000 records</option></select></div>
    </Panel>
    <Panel title="Field mapping" subtitle="Expected ThingSpeak channel field configuration">
      <div className="mapping-grid">{FIELD_NAMES.map((name,i)=><div className="mapping-item" key={name}><span>FIELD {i+1}</span><b>{name}</b></div>)}</div>
      <div className="form-note"><AlertTriangle size={16}/> This dashboard assumes the eight-field mapping documented for Sentinel. If your firmware uses a different mapping or code table, update the mapping before relying on the visualizations.</div>
    </Panel>
    <Panel title="Privacy & access" subtitle="Recommended deployment practice"><div className="privacy-list"><p><CheckCircle2 size={16}/> Use a channel Read API Key for private channels.</p><p><CheckCircle2 size={16}/> Keep the Write API Key inside ESP32 firmware only.</p><p><CheckCircle2 size={16}/> Do not commit API keys to GitHub.</p><p><CheckCircle2 size={16}/> For a public deployment, put private channel access behind a backend proxy rather than shipping a private key in frontend code.</p></div></Panel>
  </div>;
}

export default App;
