import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { MapContainer, TileLayer, Circle, Marker, Popup, Polyline, Tooltip as MapTooltip, useMap, useMapEvents } from 'react-leaflet';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import L from 'leaflet';
import {
  Battery, Signal, Wifi, Compass as CompassIcon, Navigation, MapPin, AlertTriangle, Cpu,
  Activity, Wind, Thermometer, Gauge, Crosshair, Play, Pause, Home, Navigation2, Zap,
  LayoutDashboard, Map, Settings, Box, Calendar, Plane, Radio, Target, ShieldAlert, ShieldOff, Search, Clock
} from 'lucide-react';

const WS_URL = `ws://${window.location.hostname}:8765`;

function useWebSocket(url) {
  const [data, setData] = useState(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef(null);
  const sendRef = useRef(null);

  useEffect(() => {
    const ws = new WebSocket(url);
    ws.onopen = () => { 
      console.log('[WS] Connected'); 
      setConnected(true);
    };
    ws.onmessage = (event) => { 
      try { 
        const parsed = JSON.parse(event.data);
        // console.log('[WS] Data:', parsed?.position);
        setData(parsed); 
      } catch (e) { console.error('[WS] Parse error:', e); } 
    };
    ws.onerror = (e) => console.error('[WS] Error:', e);
    ws.onclose = () => { console.log('[WS] Disconnected'); setConnected(false); };
    sendRef.current = (action, params = {}) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ action, ...params })); };
    return () => ws.close();
  }, [url]);

  return { data, connected, send: sendRef.current };
}

function useHistory(maxLength = 50) {
  const [history, setHistory] = useState([]);
  const maxLengthRef = useRef(maxLength);
  maxLengthRef.current = maxLength;
  const add = useCallback((point) => {
    setHistory(prev => {
      const newHistory = [...prev, point];
      return newHistory.length > maxLengthRef.current ? newHistory.slice(-maxLengthRef.current) : newHistory;
    });
  }, []);
  return [history, add];
}

function DroneModel({ roll = 0, pitch = 0, yaw = 0 }) {
  const groupRef = useRef();
  useFrame(() => { if (groupRef.current) { groupRef.current.rotation.x = (pitch * Math.PI) / 180; groupRef.current.rotation.y = (yaw * Math.PI) / 180; groupRef.current.rotation.z = (roll * Math.PI) / 180; } });
  return (
    <group ref={groupRef}>
      <mesh position={[0, 0, 0]}><boxGeometry args={[0.8, 0.15, 0.5]} /><meshStandardMaterial color="#2a2a3a" metalness={0.8} roughness={0.2} /></mesh>
      {[[0.6, 0, 0], [-0.6, 0, 0], [0, 0, 0.5], [0, 0, -0.5]].map((pos, i) => (<mesh key={i} position={pos} rotation={[i < 2 ? 0 : Math.PI/2, 0, i < 2 ? Math.PI/2 : 0]}><cylinderGeometry args={[0.04, 0.04, 0.5]} /><meshStandardMaterial color="#1a1a2a" metalness={0.9} roughness={0.1} /></mesh>))}
      {[[0.9, 0.1, 0.7], [-0.9, 0.1, 0.7], [0.9, 0.1, -0.7], [-0.9, 0.1, -0.7]].map((pos, i) => (<group key={i} position={pos}><mesh><cylinderGeometry args={[0.12, 0.12, 0.08]} /><meshStandardMaterial color="#00d4ff" emissive="#00d4ff" emissiveIntensity={0.3} /></mesh></group>))}
      <mesh position={[0, 0.08, 0.26]}><boxGeometry args={[0.6, 0.02, 0.02]} /><meshStandardMaterial color="#ff4466" emissive="#ff4466" emissiveIntensity={1} /></mesh>
      <mesh position={[0, 0.08, -0.26]}><boxGeometry args={[0.6, 0.02, 0.02]} /><meshStandardMaterial color="#00ff88" emissive="#00ff88" emissiveIntensity={1} /></mesh>
    </group>
  );
}

function AttitudeIndicator({ roll = 0, pitch = 0 }) {
  return (<div className="attitude-container"><div className="attitude-indicator" style={{ transform: `rotate(${-roll}deg) translateY(${pitch * 2}px)` }}><div className="attitude-wings" /></div><div className="attitude-center" /></div>);
}

function Compass({ heading = 0 }) {
  return (
    <div className="compass-container">
      <div className="compass">
        <div className="compass-needle" style={{ transform: `rotate(${heading}deg)` }}>
          <div className="needle-north" />
          <div className="needle-south" />
        </div>
        <div className="compass-dot" />
        <span className="compass-marker n">N</span>
        <span className="compass-marker e">E</span>
        <span className="compass-marker s">S</span>
        <span className="compass-marker w">W</span>
        <div className="compass-heading">{Math.round(heading)}°</div>
      </div>
    </div>
  );
}

function MapFollower({ position }) {
  const map = useMap();
  useEffect(() => {
    if (position && typeof position.lat === 'number') {
      map.panTo([position.lat, position.lon], { animate: true, duration: 0.5 });
    }
  }, [map, position?.lat, position?.lon]);
  return null;
}

function DroneMap({ position, waypoints, geofence, target, flightPath, missionRoute, missionName, onMapClick, flightState, wasAirborne }) {
  const isLanded = flightState === 'ground' && wasAirborne;
  const droneIcon = isLanded
    ? L.divIcon({
        className: 'drone-marker',
        html: '<div style="width:32px;height:32px;background:#ffaa00;border-radius:4px;border:3px solid white;box-shadow:0 0 16px #ffaa00;display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;background:white;border-radius:50%;"></div></div>',
        iconSize: [32, 32],
        iconAnchor: [16, 16]
      })
    : L.divIcon({
        className: 'drone-marker',
        html: '<div style="width:32px;height:32px;background:#00d4ff;border-radius:50%;border:3px solid white;box-shadow:0 0 20px #00d4ff, 0 0 40px #00d4ff;animation:pulse-drone 1s infinite;display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;background:white;border-radius:50%;"></div></div>',
        iconSize: [32, 32],
        iconAnchor: [16, 16]
      });
  const homeIcon   = L.divIcon({ className: 'home-marker',   html: '<div style="width:20px;height:20px;background:#ffaa00;border-radius:2px;border:2px solid white;box-shadow:0 0 10px #ffaa00;transform:rotate(45deg);"></div>', iconSize: [20, 20], iconAnchor: [10, 10] });
  const targetIcon = L.divIcon({ className: 'target-marker', html: '<div style="width:20px;height:20px;background:transparent;border:2px solid #aa66ff;border-radius:50%;box-shadow:0 0 10px #aa66ff;"></div>', iconSize: [20, 20], iconAnchor: [10, 10] });
  const initCenter = [position?.lat || AVIANO_LAT, position?.lon || AVIANO_LON];
  return (
    <MapContainer center={initCenter} zoom={8} style={{ height: '100%', width: '100%' }}>
      <TileLayer attribution='&copy; OpenStreetMap' url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png" />
      <MapFollower position={position} />
      {geofence && <Circle center={[geofence.center_lat, geofence.center_lon]} radius={geofence.radius_m} pathOptions={{ color: geofence.breached ? '#ff4466' : '#00d4ff', fillOpacity: 0.1, weight: 2, dashArray: '5, 10' }} />}

      {/* Waypoint markers */}
      {waypoints && waypoints.map((wp, i) => (
        <Marker key={i} position={[wp.lat, wp.lon]} icon={i === 0 ? homeIcon : targetIcon}>
          <MapTooltip permanent direction="top" offset={[0, -14]} className={i === 0 ? 'map-lbl-home' : 'map-lbl-wp'}>
            {i === 0 ? 'Aviano AB' : wp.name}
          </MapTooltip>
          <Popup><div style={{color:'#000'}}><strong>{wp.name}</strong><br/>Alt: {wp.alt}m</div></Popup>
        </Marker>
      ))}

      {/* Flight path (flown) */}
      {flightPath && flightPath.length > 1 && <Polyline positions={flightPath} pathOptions={{ color: '#00ff88', weight: 3, opacity: 0.7 }} />}

      {/* Planned mission route (dashed orange) */}
      {missionRoute && missionRoute.length === 2 && <Polyline positions={missionRoute} pathOptions={{ color: '#ffaa00', weight: 2, dashArray: '10, 6', opacity: 0.85 }} />}

      {/* Mission target marker */}
      {target && (
        <Marker position={[target.lat, target.lon]} icon={targetIcon}>
          <MapTooltip permanent direction="top" offset={[0, -14]} className="map-lbl-target">
            {missionName || 'Target'}
          </MapTooltip>
          <Popup><div style={{color:'#000'}}><strong>{missionName || 'Target'}</strong><br/>Alt: {target.alt}m</div></Popup>
        </Marker>
      )}

      {/* Drone marker */}
      {position && (
        <Marker position={[position.lat, position.lon]} icon={droneIcon}>
          <MapTooltip permanent direction="bottom" offset={[0, 14]} className={isLanded ? 'map-lbl-landed' : 'map-lbl-drone'}>
            {isLanded ? '✓ LANDED' : `MQ-9B · ${position.alt?.toFixed(0)}m`}
          </MapTooltip>
          <Popup><div style={{color:'#000'}}><strong>MQ-9B SkyGuardian</strong><br/>Lat: {position.lat?.toFixed(5)}<br/>Lon: {position.lon?.toFixed(5)}<br/>Alt: {position.alt?.toFixed(1)}m<br/>State: {flightState}</div></Popup>
        </Marker>
      )}
      {onMapClick && <MapClickHandler onMapClick={onMapClick} />}
    </MapContainer>
  );
}


function SVal({ label, value, color }) {
  return (
    <div className="sensor-value">
      <span className="label">{label}</span>
      <span className="value" style={color ? { color } : {}}>{value}</span>
    </div>
  );
}

function TelemetryPage({ data }) {
  const battery   = data?.battery     || { percent: 100, voltage: 22.2, current: 0, temp: 25, capacity_mah: 5200, used_mah: 0 };
  const temperature = data?.temperature || { internal: 35, external: 20 };
  const gps       = data?.gps         || { satellites: 0, fix: 0, hdop: 1, ground_speed: 0 };
  const barometer = data?.barometer   || { alt: 0, pressure: 1013 };
  const imu       = data?.imu         || { accel: { x:0, y:0, z:-9.81 }, gyro: { x:0, y:0, z:0 }, mag: { x:0, y:0, z:0 } };
  const motors    = data?.motors      || { rpm: [0,0,0,0], throttle: [0,0,0,0], temp: [25,25,25,25] };
  const signal    = data?.signal      || { strength: -45, quality: 100 };
  const attitude  = data?.attitude    || { roll: 0, pitch: 0, yaw: 0 };
  const velocity  = data?.velocity    || { vx:0, vy:0, vz:0, speed:0, heading:0, ground_course:0 };
  const flight    = data?.flight      || { mode: 'STABILIZE', state: 'ground', armed: false };
  const engine    = data?.engine      || { egt:0, rpm_pct:0, torque_pct:0, oil_temp:30, oil_pressure:0 };
  const fuel      = data?.fuel        || { quantity:22950, flow:0, consumed:0, endurance_h:0, capacity:22950 };
  const air_data  = data?.air_data    || { ias:0, tas:0, vertical_speed:0, mach:0, density_alt:0 };
  const elec      = data?.electrical  || { bus_voltage:28, generator_load:0, avionics_current:0, total_power:0 };
  const link      = data?.datalink    || { uplink_kbps:0, downlink_kbps:0, latency_ms:0, mode:'—', packet_loss_pct:0 };
  const env       = data?.environment || { wind_speed:0, wind_direction:0, wind_gusts:0, humidity:60, icing_risk:'LOW', qnh:1013 };
  const flightTime = data?.flight_time || 0;
  const distKm    = (data?.flight_tracking?.distance_traveled || 0) / 1000;

  const getBatteryClass = p => p > 50 ? 'high' : p > 20 ? 'medium' : 'low';
  const icingColor = { LOW: '#00ff88', MEDIUM: '#ffaa00', HIGH: '#ff4466' };
  const fmtTime = s => { const h = Math.floor(s/3600); const m = Math.floor((s%3600)/60); const sec = Math.floor(s%60); return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`; };
  const windCardDir = d => { const dirs = ['N','NE','E','SE','S','SW','W','NW']; return dirs[Math.round(d/45)%8]; };

  return (
    <div className="page-content"><div className="page-grid">

      {/* Battery */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Battery size={14}/>Battery</span></div>
        <div className="metric">
          <span className={`metric-value ${battery.percent > 50 ? 'green' : battery.percent > 20 ? 'orange' : 'red'}`}>{battery.percent?.toFixed(0)}<span className="metric-unit">%</span></span>
          <div className="battery-bar"><div className={`battery-fill ${getBatteryClass(battery.percent)}`} style={{width:`${battery.percent}%`}}/></div>
        </div>
        <div className="grid-2" style={{marginTop:'10px'}}>
          <SVal label="Voltage" value={`${battery.voltage?.toFixed(2)} V`}/>
          <SVal label="Current" value={`${battery.current?.toFixed(1)} A`}/>
          <SVal label="Used" value={`${battery.used_mah?.toFixed(0)} mAh`}/>
          <SVal label="Capacity" value={`${battery.capacity_mah} mAh`}/>
          <SVal label="Cell Temp" value={`${battery.temp?.toFixed(0)} °C`}/>
          <SVal label="Power" value={`${(battery.voltage * battery.current)?.toFixed(0)} W`}/>
        </div>
      </div>

      {/* Flight Status */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Navigation2 size={14}/>Flight Status</span></div>
        <div style={{display:'flex', alignItems:'center', gap:'10px', padding:'10px', background:'var(--bg-tertiary)', borderRadius:'8px', marginBottom:'10px'}}>
          <span className={`flight-mode-badge ${flight.mode === 'AUTO' ? 'auto' : flight.mode === 'RTL' ? 'rtl' : flight.mode === 'LAND' ? 'land' : 'stabilize'}`}>{flight.mode}</span>
          <span style={{color: flight.armed ? '#00ff88' : '#ff4466', fontSize:'13px', fontFamily:'JetBrains Mono,monospace'}}>{flight.armed ? '✓ ARMED' : '○ DISARMED'}</span>
        </div>
        <div className="grid-2">
          <SVal label="State" value={flight.state?.toUpperCase()}/>
          <SVal label="Flight Time" value={fmtTime(flightTime)} color="#00d4ff"/>
          <SVal label="Speed" value={`${velocity.speed?.toFixed(1)} m/s`}/>
          <SVal label="Heading" value={`${velocity.heading?.toFixed(1)}°`}/>
          <SVal label="Dist. Traveled" value={`${distKm.toFixed(2)} km`}/>
          <SVal label="V/S" value={`${air_data.vertical_speed >= 0 ? '+' : ''}${air_data.vertical_speed?.toFixed(1)} m/s`} color={air_data.vertical_speed > 0.5 ? '#00ff88' : air_data.vertical_speed < -0.5 ? '#ffaa00' : '#00d4ff'}/>
        </div>
      </div>

      {/* Engine */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Zap size={14}/>Engine — TPE331-10GD</span></div>
        <div className="grid-2">
          <SVal label="EGT" value={`${engine.egt?.toFixed(0)} °C`} color={engine.egt > 750 ? '#ff4466' : engine.egt > 650 ? '#ffaa00' : '#00d4ff'}/>
          <SVal label="Engine RPM" value={`${engine.rpm_pct?.toFixed(1)} %`}/>
          <SVal label="Torque" value={`${engine.torque_pct?.toFixed(1)} %`}/>
          <SVal label="Oil Temp" value={`${engine.oil_temp?.toFixed(1)} °C`} color={engine.oil_temp > 100 ? '#ff4466' : '#00d4ff'}/>
          <SVal label="Oil Pressure" value={`${engine.oil_pressure?.toFixed(1)} PSI`} color={engine.oil_pressure < 30 && engine.oil_pressure > 0 ? '#ff4466' : '#00d4ff'}/>
          <SVal label="Status" value={engine.rpm_pct > 5 ? 'RUNNING' : 'OFF'} color={engine.rpm_pct > 5 ? '#00ff88' : '#555566'}/>
        </div>
      </div>

      {/* Fuel */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Gauge size={14}/>Fuel System — JP-8</span></div>
        <div className="metric">
          <span className={`metric-value small ${fuel.quantity > 6800 ? 'green' : fuel.quantity > 2290 ? 'orange' : 'red'}`}>{fuel.quantity?.toFixed(0)}<span className="metric-unit">L</span></span>
          <div className="battery-bar" style={{marginTop:'6px'}}><div className={`battery-fill ${fuel.quantity > 6800 ? 'high' : fuel.quantity > 2290 ? 'medium' : 'low'}`} style={{width:`${(fuel.quantity/(fuel.capacity||22950))*100}%`}}/></div>
        </div>
        <div className="grid-2" style={{marginTop:'10px'}}>
          <SVal label="Flow Rate" value={`${fuel.flow?.toFixed(0)} L/h`}/>
          <SVal label="Consumed" value={`${fuel.consumed?.toFixed(0)} L`}/>
          <SVal label="Endurance" value={fuel.endurance_h > 0 ? `${fuel.endurance_h?.toFixed(1)} h` : '—'} color="#00ff88"/>
          <SVal label="Capacity" value="22 950 L"/>
        </div>
      </div>

      {/* Air Data */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Wind size={14}/>Air Data System</span></div>
        <div className="grid-2">
          <SVal label="IAS" value={`${air_data.ias?.toFixed(1)} m/s`}/>
          <SVal label="TAS" value={`${air_data.tas?.toFixed(1)} m/s`}/>
          <SVal label="Mach" value={air_data.mach?.toFixed(4)}/>
          <SVal label="Vertical Spd" value={`${air_data.vertical_speed >= 0 ? '+' : ''}${air_data.vertical_speed?.toFixed(2)} m/s`}/>
          <SVal label="Density Alt" value={`${air_data.density_alt?.toFixed(0)} m`}/>
          <SVal label="Baro Alt" value={`${barometer.alt?.toFixed(0)} m`}/>
        </div>
      </div>

      {/* Signal & Datalink */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Signal size={14}/>Signal & Datalink</span></div>
        <div className="grid-2">
          <SVal label="RSSI" value={`${signal.strength?.toFixed(0)} dBm`} color={signal.strength > -60 ? '#00ff88' : signal.strength > -80 ? '#ffaa00' : '#ff4466'}/>
          <SVal label="Link Quality" value={`${signal.quality?.toFixed(0)} %`} color={signal.quality > 70 ? '#00ff88' : signal.quality > 40 ? '#ffaa00' : '#ff4466'}/>
          <SVal label="Mode" value={link.mode} color="#aa66ff"/>
          <SVal label="Latency" value={`${link.latency_ms?.toFixed(0)} ms`} color={link.latency_ms > 500 ? '#ffaa00' : '#00d4ff'}/>
          <SVal label="DL Rate" value={`${link.downlink_kbps?.toFixed(1)} kbps`}/>
          <SVal label="UL Rate" value={`${link.uplink_kbps?.toFixed(1)} kbps`}/>
          <SVal label="Pkt Loss" value={`${link.packet_loss_pct?.toFixed(2)} %`} color={link.packet_loss_pct > 2 ? '#ff4466' : '#00d4ff'}/>
          <SVal label="QNH" value={`${env.qnh?.toFixed(2)} hPa`}/>
        </div>
      </div>

      {/* GPS */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Crosshair size={14}/>GPS</span></div>
        <div className="grid-2" style={{marginBottom:'8px'}}>
          <SVal label="Fix" value={gps.fix === 3 ? '3D Fix' : gps.fix === 2 ? '2D Fix' : 'No Fix'} color={gps.fix === 3 ? '#00ff88' : '#ff4466'}/>
          <SVal label="Satellites" value={gps.satellites} color={gps.satellites >= 10 ? '#00ff88' : gps.satellites >= 6 ? '#ffaa00' : '#ff4466'}/>
          <SVal label="HDOP" value={gps.hdop?.toFixed(2)} color={gps.hdop < 1 ? '#00ff88' : gps.hdop < 2 ? '#ffaa00' : '#ff4466'}/>
          <SVal label="Gnd Speed" value={`${gps.ground_speed?.toFixed(1)} m/s`}/>
        </div>
        <div style={{display:'flex', flexDirection:'column', gap:'6px'}}>
          <div className="sensor-value">
            <span className="label">Latitude</span>
            <span className="value" style={{fontFamily:'JetBrains Mono,monospace', fontSize:'12px'}}>{data?.position?.lat?.toFixed(6) ?? '—'}</span>
          </div>
          <div className="sensor-value">
            <span className="label">Longitude</span>
            <span className="value" style={{fontFamily:'JetBrains Mono,monospace', fontSize:'12px'}}>{data?.position?.lon?.toFixed(6) ?? '—'}</span>
          </div>
          <div className="sensor-value">
            <span className="label">Altitude</span>
            <span className="value">{data?.position?.alt?.toFixed(1) ?? '—'} m</span>
          </div>
        </div>
      </div>

      {/* Temperature */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Thermometer size={14}/>Temperature</span></div>
        <div className="grid-2">
          <SVal label="Internal" value={`${temperature.internal?.toFixed(1)} °C`} color={temperature.internal > 70 ? '#ff4466' : '#00d4ff'}/>
          <SVal label="External" value={`${temperature.external?.toFixed(1)} °C`}/>
          <SVal label="Battery" value={`${battery.temp?.toFixed(1)} °C`} color={battery.temp > 45 ? '#ffaa00' : '#00d4ff'}/>
          <SVal label="Engine Oil" value={`${engine.oil_temp?.toFixed(1)} °C`}/>
          <SVal label="Motor Avg" value={`${(motors.temp?.reduce((a,b)=>a+b,0)/4)?.toFixed(1)} °C`}/>
          <SVal label="EGT" value={`${engine.egt?.toFixed(0)} °C`} color={engine.egt > 750 ? '#ff4466' : '#00d4ff'}/>
        </div>
      </div>

      {/* Electrical */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Zap size={14}/>Electrical — 28V DC</span></div>
        <div className="grid-2">
          <SVal label="Bus Voltage" value={`${elec.bus_voltage?.toFixed(2)} V`} color={elec.bus_voltage < 26 ? '#ff4466' : '#00ff88'}/>
          <SVal label="Generator Load" value={`${elec.generator_load?.toFixed(1)} %`}/>
          <SVal label="Avionics I" value={`${elec.avionics_current?.toFixed(1)} A`}/>
          <SVal label="Total Power" value={`${elec.total_power?.toFixed(0)} W`}/>
        </div>
      </div>

      {/* Environment */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Wind size={14}/>Environment</span></div>
        <div className="grid-2">
          <SVal label="Wind Speed" value={`${env.wind_speed?.toFixed(1)} m/s`}/>
          <SVal label="Wind From" value={`${windCardDir(env.wind_direction)} (${env.wind_direction?.toFixed(0)}°)`}/>
          <SVal label="Gusts" value={`${env.wind_gusts?.toFixed(1)} m/s`}/>
          <SVal label="Humidity" value={`${env.humidity?.toFixed(0)} %`}/>
          <SVal label="Icing Risk" value={env.icing_risk} color={icingColor[env.icing_risk] || '#00ff88'}/>
          <SVal label="QNH" value={`${env.qnh?.toFixed(2)} hPa`}/>
        </div>
      </div>

      {/* Attitude */}
      <div className="card">
        <div className="card-header"><span className="card-title"><CompassIcon size={14}/>Attitude</span></div>
        <div className="grid-2">
          <SVal label="Roll" value={`${attitude.roll?.toFixed(2)}°`} color="#ffaa00"/>
          <SVal label="Pitch" value={`${attitude.pitch?.toFixed(2)}°`} color="#00d4ff"/>
          <SVal label="Yaw" value={`${attitude.yaw?.toFixed(2)}°`}/>
          <SVal label="Heading" value={`${velocity.heading?.toFixed(1)}°`}/>
          <SVal label="Vx" value={`${velocity.vx?.toFixed(2)} m/s`}/>
          <SVal label="Vy" value={`${velocity.vy?.toFixed(2)} m/s`}/>
        </div>
      </div>

      {/* IMU */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Activity size={14}/>IMU</span></div>
        <div style={{marginBottom:'8px', fontSize:'10px', color:'#555566', fontFamily:'JetBrains Mono,monospace', letterSpacing:'1px'}}>ACCELEROMETER (m/s²)</div>
        <div className="grid-3" style={{marginBottom:'10px'}}>
          <SVal label="X" value={imu.accel?.x?.toFixed(2)}/>
          <SVal label="Y" value={imu.accel?.y?.toFixed(2)}/>
          <SVal label="Z" value={imu.accel?.z?.toFixed(2)}/>
        </div>
        <div style={{marginBottom:'8px', fontSize:'10px', color:'#555566', fontFamily:'JetBrains Mono,monospace', letterSpacing:'1px'}}>GYROSCOPE (°/s)</div>
        <div className="grid-3" style={{marginBottom:'10px'}}>
          <SVal label="X" value={imu.gyro?.x?.toFixed(2)}/>
          <SVal label="Y" value={imu.gyro?.y?.toFixed(2)}/>
          <SVal label="Z" value={imu.gyro?.z?.toFixed(2)}/>
        </div>
        <div style={{marginBottom:'8px', fontSize:'10px', color:'#555566', fontFamily:'JetBrains Mono,monospace', letterSpacing:'1px'}}>MAGNETOMETER (µT)</div>
        <div className="grid-3">
          <SVal label="X" value={imu.mag?.x?.toFixed(1)}/>
          <SVal label="Y" value={imu.mag?.y?.toFixed(1)}/>
          <SVal label="Z" value={imu.mag?.z?.toFixed(1)}/>
        </div>
      </div>

      {/* Motors */}
      <div className="card">
        <div className="card-header"><span className="card-title"><Box size={14}/>Motors (4×)</span></div>
        <div style={{display:'grid', gridTemplateColumns:'36px 1fr 1fr 1fr', gap:'5px', alignItems:'center'}}>
          {/* Header row */}
          {['', 'RPM', 'Throttle', 'Temp'].map(h => (
            <div key={h} style={{fontSize:'9px', color:'#555566', fontFamily:'JetBrains Mono,monospace', letterSpacing:'0.5px', textAlign:'center', padding:'4px 0'}}>{h}</div>
          ))}
          {/* Motor rows */}
          {motors.rpm?.map((rpm, i) => [
            <div key={`lbl${i}`} style={{fontSize:'10px', color:'#8888aa', fontFamily:'JetBrains Mono,monospace', padding:'6px 0', textAlign:'center'}}>M{i+1}</div>,
            <div key={`rpm${i}`} style={{padding:'6px 8px', background:'var(--bg-tertiary)', borderRadius:'5px', textAlign:'center', fontFamily:'JetBrains Mono,monospace', fontSize:'12px', color:'#00d4ff'}}>{rpm?.toFixed(0)}</div>,
            <div key={`thr${i}`} style={{padding:'6px 8px', background:'var(--bg-tertiary)', borderRadius:'5px', textAlign:'center', fontFamily:'JetBrains Mono,monospace', fontSize:'12px', color:'#00d4ff'}}>{motors.throttle?.[i]?.toFixed(0)}%</div>,
            <div key={`tmp${i}`} style={{padding:'6px 8px', background:'var(--bg-tertiary)', borderRadius:'5px', textAlign:'center', fontFamily:'JetBrains Mono,monospace', fontSize:'12px', color: motors.temp?.[i] > 80 ? '#ff4466' : '#00d4ff'}}>{motors.temp?.[i]?.toFixed(0)}°C</div>,
          ])}
        </div>
      </div>

    </div></div>
  );
}

function NavigationPage({ data, telemetryHistory, onSend }) {
  const position   = data?.position   || { lat: AVIANO_LAT, lon: AVIANO_LON, alt: 0 };
  const navigation = data?.navigation || { waypoints: [], waypoint_index: 0, distance_to_home: 0, distance_to_target: 0 };
  const geofence   = data?.geofence   || { center_lat: AVIANO_LAT, center_lon: AVIANO_LON, radius_m: 11000000, breached: false };
  const velocity   = data?.velocity   || { speed: 0, heading: 0 };
  const flight     = data?.flight     || { state: 'ground' };

  // Track if the drone has ever been airborne in this session
  const wasAirborneRef = useRef(false);
  if (flight.state !== 'ground') wasAirborneRef.current = true;

  const handleMapClick = (lat, lon) => {
    if (onSend) onSend('set_target', {
      lat,
      lon,
      name: `Custom (${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E)`,
    });
  };

  const target = (navigation.direct_to && navigation.target_lat)
    ? { lat: navigation.target_lat, lon: navigation.target_lon, alt: navigation.target_alt }
    : null;

  const flightPath = telemetryHistory.map(t => [t.lat, t.lon]);

  // Planned route line: drone → mission target (orange dashed)
  const missionRoute = (navigation.direct_to && target)
    ? [[position.lat, position.lon], [target.lat, target.lon]]
    : null;

  const missionName   = navigation.mission_target_name || '';
  const distRemaining = navigation.distance_to_target ?? null;

  return (
    <div className="page-content nav-page">
      <div className="map-section">
        <DroneMap position={position} waypoints={navigation.waypoints?.slice(0, 1)} geofence={geofence}
          target={target} flightPath={flightPath} missionRoute={missionRoute} missionName={missionName}
          onMapClick={onSend ? handleMapClick : undefined}
          flightState={flight.state} wasAirborne={wasAirborneRef.current} />
      </div>
      <div className="nav-stats">

        {/* Mission status */}
        {navigation.direct_to && (
          <div className="card" style={{ borderColor: 'rgba(255,170,0,0.4)', background: 'rgba(255,170,0,0.05)' }}>
            <div className="card-header"><span className="card-title" style={{ color: '#ffaa00' }}><Crosshair size={14}/>Active Mission</span></div>
            <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '13px', fontWeight: 700, color: '#ffaa00', marginBottom: '8px' }}>
              {missionName || 'Custom Target'}
            </div>
            <div className="grid-2">
              <div className="metric">
                <span className="metric-value small orange">{distRemaining != null ? (distRemaining / 1000).toFixed(1) : '—'}</span>
                <span className="metric-label">km remaining</span>
              </div>
              <div className="metric">
                <span className="metric-value small green">{velocity.speed?.toFixed(0)}</span>
                <span className="metric-label">m/s speed</span>
              </div>
            </div>
          </div>
        )}

        <div className="card">
          <div className="card-header"><span className="card-title"><MapPin size={14}/>Navigation</span></div>
          <div className="grid-2">
            <div className="metric"><span className="metric-value small orange">{(navigation.distance_to_home / 1000)?.toFixed(1)}</span><span className="metric-label">km to Home</span></div>
            <div className="metric"><span className="metric-value small purple">{(navigation.distance_to_target / 1000)?.toFixed(1)}</span><span className="metric-label">km to Target</span></div>
          </div>
          {!navigation.direct_to && (
            <div style={{ marginTop: '12px' }}>
              <div className="sensor-value"><span className="label">Waypoint</span><span className="value">{navigation.waypoint_index || 0} / {(navigation.waypoints?.length || 1) - 1}</span></div>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header"><span className="card-title"><Wind size={14}/>Flight Data</span></div>
          <div className="grid-2">
            <div className="metric"><span className="metric-value small cyan">{position.alt?.toFixed(0)}</span><span className="metric-label">Altitude (m)</span></div>
            <div className="metric"><span className="metric-value small green">{velocity.speed?.toFixed(0)}</span><span className="metric-label">Speed (m/s)</span></div>
          </div>
          <div style={{ marginTop: '8px' }}>
            <div className="sensor-value"><span className="label">Distance Traveled</span><span className="value">{(data?.flight_tracking?.distance_traveled / 1000)?.toFixed(1) || 0} km</span></div>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><span className="card-title"><Gauge size={14}/>Altitude History</span></div>
          <div className="chart-container">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={telemetryHistory}>
                <defs><linearGradient id="altGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#00d4ff" stopOpacity={0.3}/><stop offset="95%" stopColor="#00d4ff" stopOpacity={0}/></linearGradient></defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#333"/>
                <XAxis dataKey="time" tick={{fontSize:10,fill:'#666'}}/>
                <YAxis tick={{fontSize:10,fill:'#666'}} domain={['auto','auto']}/>
                <Tooltip contentStyle={{background:'#1a1a25',border:'1px solid #333',borderRadius:'8px'}}/>
                <Area type="monotone" dataKey="alt" stroke="#00d4ff" fill="url(#altGrad)" strokeWidth={2}/>
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>
    </div>
  );
}

function LynxRadar() {
  const canvasRef = useRef(null);
  const [radarMode, setRadarMode] = useState('GMTI');
  const [radarRange, setRadarRange] = useState(50);
  const [radarActive, setRadarActive] = useState(true);
  const sweepAngleRef = useRef(0);
  const contactsRef = useRef([]);
  const radarActiveRef = useRef(true);
  const radarRangeRef = useRef(50);
  const animFrameRef = useRef(null);
  const lastTimeRef = useRef(0);

  radarActiveRef.current = radarActive;
  radarRangeRef.current = radarRange;

  useEffect(() => {
    const rng = Math.random.bind(Math);
    if (radarMode === 'GMTI') {
      contactsRef.current = Array.from({ length: 6 }, (_, i) => ({
        id: i, angle: rng() * 360, dist: 0.2 + rng() * 0.65,
        angularSpeed: (rng() - 0.5) * 0.025, cls: 'VEHICLE'
      }));
    } else if (radarMode === 'SAR') {
      contactsRef.current = Array.from({ length: 10 }, (_, i) => ({
        id: i, angle: rng() * 360, dist: 0.1 + rng() * 0.82,
        angularSpeed: 0, cls: 'STRUCTURE'
      }));
    } else {
      contactsRef.current = Array.from({ length: 4 }, (_, i) => ({
        id: i, angle: rng() * 360, dist: 0.3 + rng() * 0.55,
        angularSpeed: (rng() - 0.5) * 0.006, cls: i < 2 ? 'VES-L' : 'VES-S'
      }));
    }
  }, [radarMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const draw = (timestamp) => {
      const dt = Math.min(timestamp - lastTimeRef.current, 50);
      lastTimeRef.current = timestamp;
      const W = canvas.width, H = canvas.height;
      const cx = W / 2, cy = H / 2;
      const R = Math.min(W, H) / 2 - 6;
      const active = radarActiveRef.current;
      const range = radarRangeRef.current;

      if (active) {
        sweepAngleRef.current = (sweepAngleRef.current + dt * 0.045) % 360;
        contactsRef.current.forEach(c => {
          c.angle = (c.angle + c.angularSpeed * dt + 360) % 360;
        });
      }

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#030a03';
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

      for (let i = 1; i <= 4; i++) {
        ctx.beginPath(); ctx.arc(cx, cy, R * i / 4, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0,220,80,0.13)'; ctx.lineWidth = 1; ctx.stroke();
        if (i < 4) {
          ctx.fillStyle = 'rgba(0,220,80,0.38)';
          ctx.font = '8px monospace';
          ctx.fillText(`${(range * i / 4).toFixed(0)}`, cx + R * i / 4 + 3, cy - 3);
        }
      }
      ctx.beginPath();
      ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
      ctx.strokeStyle = 'rgba(0,220,80,0.1)'; ctx.lineWidth = 1; ctx.stroke();

      if (active) {
        const sweepRad = (sweepAngleRef.current - 90) * Math.PI / 180;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R - 1, sweepRad - Math.PI * 0.5, sweepRad);
        ctx.closePath();
        const fg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
        fg.addColorStop(0, 'rgba(0,255,80,0.09)');
        fg.addColorStop(1, 'rgba(0,255,80,0.0)');
        ctx.fillStyle = fg; ctx.fill(); ctx.restore();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + R * Math.cos(sweepRad), cy + R * Math.sin(sweepRad));
        ctx.strokeStyle = 'rgba(0,255,80,0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
      }

      contactsRef.current.forEach(c => {
        const aRad = (c.angle - 90) * Math.PI / 180;
        const x = cx + R * c.dist * Math.cos(aRad);
        const y = cy + R * c.dist * Math.sin(aRad);
        const diff = ((sweepAngleRef.current - c.angle) + 360) % 360;
        const alpha = diff < 25 ? 1 : Math.max(0, 1 - (diff - 25) / 100);
        if (alpha > 0.05) {
          ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(0,255,80,${alpha})`; ctx.fill();
          ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(0,255,80,${alpha * 0.15})`; ctx.fill();
        }
      });

      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0,220,80,0.4)'; ctx.lineWidth = 2; ctx.stroke();
      animFrameRef.current = requestAnimationFrame(draw);
    };

    animFrameRef.current = requestAnimationFrame(draw);
    return () => { if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current); };
  }, []);

  const modes = ['SAR', 'GMTI', 'Maritime'];
  const ranges = [25, 50, 100, 200];
  const resolutionMap = { SAR: '0.3 m', GMTI: 'N/A', Maritime: '5 m' };
  const prfMap = { SAR: '5 kHz', GMTI: '10 kHz', Maritime: '3 kHz' };

  return (
    <div className="card" style={{ gridColumn: '1 / -1' }}>
      <div className="card-header">
        <span className="card-title"><Radio size={14} />Lynx Multi-mode Radar</span>
        <span style={{
          fontSize: '10px', fontFamily: 'JetBrains Mono, monospace',
          color: radarActive ? '#00ff50' : '#ff4466',
          background: radarActive ? 'rgba(0,255,80,0.1)' : 'rgba(255,68,102,0.1)',
          padding: '2px 10px', borderRadius: '4px', letterSpacing: '1px'
        }}>
          {radarActive ? '● ACTIVE' : '○ STANDBY'}
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '188px 1fr', gap: '16px', alignItems: 'start' }}>
        <canvas
          ref={canvasRef}
          width={188}
          height={188}
          style={{
            borderRadius: '50%',
            border: '1px solid rgba(0,220,80,0.25)',
            boxShadow: '0 0 18px rgba(0,255,80,0.08)'
          }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div>
            <div className="metric-label" style={{ marginBottom: '5px' }}>Operating Mode</div>
            <div style={{ display: 'flex', gap: '6px' }}>
              {modes.map(m => (
                <button key={m}
                  className={`control-btn ${radarMode === m ? 'active' : ''}`}
                  style={{ fontSize: '11px', padding: '6px 8px', flex: 1 }}
                  onClick={() => setRadarMode(m)}
                >{m}</button>
              ))}
            </div>
          </div>
          <div>
            <div className="metric-label" style={{ marginBottom: '5px' }}>Range</div>
            <div style={{ display: 'flex', gap: '6px' }}>
              {ranges.map(r => (
                <button key={r}
                  className={`control-btn ${radarRange === r ? 'active' : ''}`}
                  style={{ fontSize: '11px', padding: '6px 6px', flex: 1 }}
                  onClick={() => setRadarRange(r)}
                >{r} km</button>
              ))}
            </div>
          </div>
          <div className="grid-2" style={{ gap: '6px' }}>
            <div className="sensor-value"><span className="label">Mode</span><span className="value" style={{ color: '#00ff88' }}>{radarMode}</span></div>
            <div className="sensor-value"><span className="label">Range</span><span className="value">{radarRange} km</span></div>
            <div className="sensor-value"><span className="label">Contacts</span><span className="value" style={{ color: contactsRef.current.length > 0 ? '#ffaa00' : '#555566' }}>{contactsRef.current.length}</span></div>
            <div className="sensor-value"><span className="label">Resolution</span><span className="value">{resolutionMap[radarMode]}</span></div>
            <div className="sensor-value"><span className="label">PRF</span><span className="value">{prfMap[radarMode]}</span></div>
            <div className="sensor-value"><span className="label">Az. Coverage</span><span className="value">360°</span></div>
          </div>
          <button
            className={`control-btn ${radarActive ? '' : 'active'}`}
            style={{ borderColor: radarActive ? '#ff4466' : '#00ff88' }}
            onClick={() => setRadarActive(a => !a)}
          >
            <Radio size={14} />
            {radarActive ? 'Set Standby' : 'Activate Radar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ControlsPage({ data, onCommand }) {
  const flight = data?.flight || { mode: 'STABILIZE', state: 'ground', armed: false };
  const attitude = data?.attitude || { roll: 0, pitch: 0, yaw: 0 };
  const velocity = data?.velocity || { heading: 0 };
  const failsafe = data?.failsafe || { active: false, reason: '' };
  const geofence = data?.geofence || { breached: false };
  const handleCommand = (action) => { if (onCommand) onCommand(action); };
  const getFlightModeClass = (mode) => { const m = { 'STABILIZE': 'stabilize', 'ALT_HOLD': 'alt-hold', 'AUTO': 'auto', 'RTL': 'rtl', 'LAND': 'land' }; return m[mode] || 'stabilize'; };
  return (
    <div className="page-content">
      {(failsafe.active || geofence.breached) && <div className="warning" style={{marginBottom:'12px'}}><AlertTriangle/><span>{failsafe.reason || 'Geofence Breach!'}</span></div>}
      <div className="controls-grid">
        <div className="card"><div className="card-header"><span className="card-title"><Navigation2 size={14}/>Flight Mode</span></div><div className="flight-mode"><span className={`flight-mode-badge ${getFlightModeClass(flight.mode)}`}>{flight.mode}</span><span style={{color: flight.armed ? '#00ff88' : '#ff4466', fontSize:'14px'}}>{flight.armed ? 'ARMED' : 'DISARMED'}</span></div><div className="controls" style={{marginTop:'12px'}}><button className={`control-btn ${flight.armed ? 'active' : ''}`} onClick={() => handleCommand(flight.armed ? 'disarm' : 'arm')}><Zap size={16}/>{flight.armed ? 'Disarm' : 'Arm'}</button><button className="control-btn" onClick={() => handleCommand('takeoff')} disabled={!flight.armed}><Play size={16}/>Takeoff</button><button className="control-btn" onClick={() => handleCommand('land')} disabled={!flight.armed}><Pause size={16}/>Land</button><button className="control-btn" onClick={() => handleCommand('rtl')} disabled={!flight.armed}><Home size={16}/>RTL</button><button className="control-btn" onClick={() => handleCommand('auto')} disabled={!flight.armed}><Navigation size={16}/>Auto</button><button className="control-btn" onClick={() => handleCommand('set_home')}><MapPin size={16}/>Set Home</button></div></div>
        <div className="card"><div className="card-header"><span className="card-title"><Box size={14}/>Drone View</span></div><div className="drone-3d"><Canvas camera={{position:[3,2,3],fov:50}}><ambientLight intensity={0.5}/><pointLight position={[10,10,10]} intensity={1}/><DroneModel roll={attitude.roll} pitch={attitude.pitch} yaw={attitude.yaw}/><OrbitControls enableZoom={false} enablePan={false}/></Canvas></div><div className="stats-row" style={{marginTop:'8px',justifyContent:'center'}}><div className="stat"><span className="stat-value" style={{color:'#ffaa00'}}>R: {attitude.roll?.toFixed(1)}°</span></div><div className="stat"><span className="stat-value" style={{color:'#00d4ff'}}>P: {attitude.pitch?.toFixed(1)}°</span></div></div></div>
        <div className="card"><div className="card-header"><span className="card-title"><CompassIcon size={14}/>Attitude</span></div><AttitudeIndicator roll={attitude.roll} pitch={attitude.pitch}/></div>
        <div className="card"><div className="card-header"><span className="card-title"><Navigation size={14}/>Compass</span></div><Compass heading={velocity.heading}/></div>
        <LynxRadar />
      </div>
    </div>
  );
}

const STATUS_COLOR = { READY: '#00ff88', SAFE: '#ffaa00', EXPENDED: '#444455', FAULT: '#ff4466' };
const STATUS_BG    = { READY: 'rgba(0,255,136,0.1)', SAFE: 'rgba(255,170,0,0.1)', EXPENDED: 'rgba(60,60,70,0.15)', FAULT: 'rgba(255,68,102,0.1)' };

const INITIAL_STATIONS = [
  { id:1, side:'L', pos:'L-INBD',  name:'GBU-12 Paveway II',    type:'LGB',      wt:'227 kg', status:'READY',    guidance:'LASER',    range:'12 km', fuze:'DSU-33B',   desc:'500 lb laser-guided bomb. Semi-active laser homing. CEP < 1 m.' },
  { id:2, side:'L', pos:'L-MID',   name:'AGM-114R Hellfire II', type:'ATGM',     wt:'49 kg',  status:'READY',    guidance:'LASER',    range:'8 km',  fuze:'PD / AIR',  desc:'Multi-purpose anti-tank guided missile. Blast-fragmentation warhead.' },
  { id:3, side:'L', pos:'L-OUTBD', name:'AGM-114R Hellfire II', type:'ATGM',     wt:'49 kg',  status:'SAFE',     guidance:'LASER',    range:'8 km',  fuze:'PD / AIR',  desc:'Multi-purpose anti-tank guided missile. Blast-fragmentation warhead.' },
  { id:4, side:'R', pos:'R-OUTBD', name:'AGM-114R Hellfire II', type:'ATGM',     wt:'—',      status:'EXPENDED', guidance:'LASER',    range:'8 km',  fuze:'PD / AIR',  desc:'Expended during previous engagement.' },
  { id:5, side:'R', pos:'R-MID',   name:'AGM-114M Hellfire II', type:'ATGM',     wt:'49 kg',  status:'READY',    guidance:'LASER',    range:'8 km',  fuze:'BLAST-FRAG',desc:'Hellfire M variant: enhanced blast/fragmentation for soft targets.' },
  { id:6, side:'R', pos:'R-INBD',  name:'GBU-38 JDAM',          type:'GPS-BOMB', wt:'227 kg', status:'SAFE',     guidance:'GPS / INS',range:'24 km', fuze:'FMU-152A',  desc:'500 lb GPS/INS guided bomb. All-weather precision strike. CEP ~3 m.' },
];

function DroneSchematic({ stations, selectedId, onSelect }) {
  const svgStations = [
    { id:1, x:122, y:76 }, { id:2, x:84, y:70 }, { id:3, x:46, y:64 },
    { id:4, x:274, y:64 }, { id:5, x:236, y:70 }, { id:6, x:198, y:76 },
  ];
  return (
    <svg viewBox="0 0 320 165" style={{ width: '100%', maxHeight: '130px', display: 'block' }}>
      {/* Wings */}
      <path d="M 18 72 Q 100 64 160 66 Q 220 64 302 72 L 302 82 Q 220 78 160 76 Q 100 78 18 82 Z"
        fill="#0c0c14" stroke="rgba(0,200,255,0.22)" strokeWidth="1.2" />
      {/* Fuselage */}
      <path d="M 152 18 C 148 50 146 75 146 82 C 146 110 149 135 154 148 C 157 154 163 154 166 148 C 171 135 174 110 174 82 C 174 75 172 50 168 18 C 165 13 155 13 152 18 Z"
        fill="#0c0c14" stroke="rgba(0,200,255,0.32)" strokeWidth="1.5" />
      {/* Nose camera pod */}
      <ellipse cx="160" cy="20" rx="7" ry="5" fill="#0a1a2a" stroke="rgba(0,200,255,0.5)" strokeWidth="1" />
      {/* Rear tail booms */}
      <line x1="152" y1="132" x2="118" y2="150" stroke="rgba(0,200,255,0.28)" strokeWidth="1.5" />
      <line x1="168" y1="132" x2="202" y2="150" stroke="rgba(0,200,255,0.28)" strokeWidth="1.5" />
      {/* Horizontal stabilizers */}
      <line x1="100" y1="150" x2="132" y2="150" stroke="rgba(0,200,255,0.3)" strokeWidth="2" />
      <line x1="188" y1="150" x2="220" y2="150" stroke="rgba(0,200,255,0.3)" strokeWidth="2" />
      {/* Pusher prop */}
      <circle cx="160" cy="146" r="4" fill="#0a0a14" stroke="rgba(0,200,255,0.4)" strokeWidth="1.2" />
      {/* Center line */}
      <line x1="160" y1="18" x2="160" y2="148" stroke="rgba(0,200,255,0.08)" strokeWidth="0.8" strokeDasharray="4,4" />
      {/* Station markers */}
      {svgStations.map(sp => {
        const w = stations.find(s => s.id === sp.id);
        const col = w ? STATUS_COLOR[w.status] : '#333';
        const sel = selectedId === sp.id;
        const selectable = w && w.status !== 'EXPENDED';
        return (
          <g key={sp.id} onClick={() => selectable && onSelect(sp.id)} style={{ cursor: selectable ? 'pointer' : 'default' }}>
            <circle cx={sp.x} cy={sp.y} r={sel ? 10 : 7.5}
              fill={sel ? 'rgba(0,212,255,0.25)' : STATUS_BG[w?.status] || 'transparent'}
              stroke={sel ? '#00d4ff' : col} strokeWidth={sel ? 2 : 1.5} />
            <text x={sp.x} y={sp.y + 4} textAnchor="middle" fontSize="8.5"
              fill={sel ? '#00d4ff' : col} fontFamily="monospace" fontWeight="bold">{sp.id}</text>
          </g>
        );
      })}
    </svg>
  );
}

function WeaponsPage({ data }) {
  const [masterArm, setMasterArm] = useState(false);
  const [stations, setStations] = useState(INITIAL_STATIONS);
  const [selectedId, setSelectedId] = useState(null);
  const [confirmFire, setConfirmFire] = useState(false);
  const [log, setLog] = useState([]);

  const selected = stations.find(s => s.id === selectedId);
  const readyCount = stations.filter(s => s.status === 'READY').length;
  const safeCount  = stations.filter(s => s.status === 'SAFE').length;
  const totalKg    = stations.filter(s => s.status !== 'EXPENDED').reduce((a, s) => a + (parseFloat(s.wt) || 0), 0);

  const handleMasterArm = () => {
    setMasterArm(a => !a);
    setConfirmFire(false);
  };

  const handleArmStation = (id) => {
    setStations(prev => prev.map(s => {
      if (s.id !== id || s.status === 'EXPENDED') return s;
      return { ...s, status: s.status === 'SAFE' ? 'READY' : 'SAFE' };
    }));
  };

  const handleFire = () => {
    if (!masterArm || !selected || selected.status !== 'READY') return;
    if (!confirmFire) { setConfirmFire(true); return; }
    const ts = new Date().toLocaleTimeString('it-IT');
    setStations(prev => prev.map(s => s.id === selectedId ? { ...s, status: 'EXPENDED', wt: '—' } : s));
    setLog(prev => [`[${ts}] STA ${selectedId} · ${selected.name} — RELEASED`, ...prev.slice(0, 9)]);
    setConfirmFire(false);
    setSelectedId(null);
  };

  const pos = data?.position;
  const vel = data?.velocity;
  const fireDisabled = !masterArm || !selected || selected?.status !== 'READY';

  return (
    <div className="page-content" style={{ overflowY: 'auto' }}>
      {/* Disclaimer */}
      <div style={{ textAlign: 'center', padding: '5px', background: 'rgba(255,68,102,0.07)', border: '1px solid rgba(255,68,102,0.25)', borderRadius: '6px', marginBottom: '14px', fontFamily: 'JetBrains Mono, monospace', fontSize: '10px', letterSpacing: '3px', color: 'rgba(255,68,102,0.55)' }}>
        ⚠ SIMULATION ONLY — NOT A REAL WEAPONS SYSTEM ⚠
      </div>

      <div className="weapons-grid">
        {/* ── Row 1: Master Arm + Summary ── */}
        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr auto', gap: '12px', alignItems: 'center' }}>
            <div className="sensor-value"><span className="label">Ready Stations</span><span className="value" style={{ color: '#00ff88', fontSize: '18px' }}>{readyCount} / {stations.length}</span></div>
            <div className="sensor-value"><span className="label">Safe Stations</span><span className="value" style={{ color: '#ffaa00' }}>{safeCount}</span></div>
            <div className="sensor-value"><span className="label">Payload On Board</span><span className="value">{totalKg.toFixed(0)} kg</span></div>
            <div className="sensor-value"><span className="label">System Status</span>
              <span className="value" style={{ color: masterArm ? '#ff4466' : '#00ff88', fontWeight: '700' }}>
                {masterArm ? '⚠ ARMED' : '✓ SAFE'}
              </span>
            </div>
            <button
              style={{
                padding: '14px 28px', borderRadius: '8px',
                fontFamily: 'JetBrains Mono, monospace', fontWeight: '700', fontSize: '13px', letterSpacing: '2px',
                cursor: 'pointer', transition: 'all 0.2s ease',
                background: masterArm ? 'rgba(255,68,102,0.18)' : 'rgba(0,255,136,0.1)',
                border: `2px solid ${masterArm ? '#ff4466' : '#00ff88'}`,
                color: masterArm ? '#ff4466' : '#00ff88',
                boxShadow: masterArm ? '0 0 22px rgba(255,68,102,0.35)' : '0 0 10px rgba(0,255,136,0.1)',
                animation: masterArm ? 'warning-pulse 1.5s infinite' : 'none',
              }}
              onClick={handleMasterArm}
            >
              {masterArm ? <><ShieldAlert size={16} style={{ display: 'inline', marginRight: '8px', verticalAlign: 'middle' }} />MASTER ARM</> : <><ShieldOff size={16} style={{ display: 'inline', marginRight: '8px', verticalAlign: 'middle' }} />MASTER SAFE</>}
            </button>
          </div>
        </div>

        {/* ── Row 2: Drone schematic + Station cards ── */}
        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <div className="card-header"><span className="card-title"><Target size={14} />Weapons Loadout — MQ-9B SkyGuardian (6 Hardpoints)</span></div>
          <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '20px', alignItems: 'center' }}>
            <DroneSchematic stations={stations} selectedId={selectedId} onSelect={setSelectedId} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              {stations.map(s => {
                const sel = selectedId === s.id;
                return (
                  <div key={s.id}
                    onClick={() => s.status !== 'EXPENDED' && setSelectedId(id => id === s.id ? null : s.id)}
                    style={{
                      padding: '10px', borderRadius: '8px',
                      cursor: s.status !== 'EXPENDED' ? 'pointer' : 'default',
                      background: sel ? 'rgba(0,212,255,0.12)' : STATUS_BG[s.status],
                      border: `1px solid ${sel ? '#00d4ff' : STATUS_COLOR[s.status]}`,
                      opacity: s.status === 'EXPENDED' ? 0.38 : 1,
                      transition: 'all 0.18s ease',
                    }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                      <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '9px', color: '#8888aa' }}>STA {s.id} · {s.pos}</span>
                      <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '8px', padding: '1px 6px', borderRadius: '3px', background: STATUS_BG[s.status], border: `1px solid ${STATUS_COLOR[s.status]}`, color: STATUS_COLOR[s.status], letterSpacing: '0.5px' }}>{s.status}</span>
                    </div>
                    <div style={{ fontSize: '11px', fontWeight: '600', color: '#e0e0e0', lineHeight: '1.3', marginBottom: '3px' }}>{s.name}</div>
                    <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '9px', color: '#6666aa' }}>{s.type} · {s.wt}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── Row 3 Left: Selected weapon ── */}
        <div className="card">
          <div className="card-header"><span className="card-title"><Crosshair size={14} />Weapon Details</span></div>
          {selected ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ padding: '10px 14px', background: 'var(--bg-tertiary)', borderRadius: '8px', borderLeft: `3px solid ${STATUS_COLOR[selected.status]}` }}>
                <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '15px', fontWeight: '700', color: '#00d4ff' }}>{selected.name}</div>
                <div style={{ fontSize: '11px', color: '#8888aa', marginTop: '3px' }}>Station {selected.id} · {selected.pos}</div>
              </div>
              <div style={{ fontSize: '11px', color: '#8888aa', lineHeight: '1.5', padding: '8px', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>{selected.desc}</div>
              {[['Type', selected.type], ['Weight', selected.wt], ['Guidance', selected.guidance], ['Max Range', selected.range], ['Fuze', selected.fuze], ['Status', selected.status]].map(([lbl, val]) => (
                <div className="sensor-value" key={lbl}>
                  <span className="label">{lbl}</span>
                  <span className="value" style={{ color: lbl === 'Status' ? STATUS_COLOR[selected.status] : '#00d4ff' }}>{val}</span>
                </div>
              ))}
              {selected.status !== 'EXPENDED' && (
                <button className={`control-btn ${selected.status === 'READY' ? 'active' : ''}`}
                  style={{ marginTop: '4px', borderColor: selected.status === 'READY' ? '#ffaa00' : '#00ff88', color: selected.status === 'READY' ? '#ffaa00' : '#00ff88' }}
                  onClick={() => handleArmStation(selected.id)}>
                  {selected.status === 'SAFE' ? '→ ARM Station' : '→ SAFE Station'}
                </button>
              )}
            </div>
          ) : (
            <div style={{ padding: '32px', textAlign: 'center', color: '#444455', fontFamily: 'JetBrains Mono, monospace', fontSize: '11px', letterSpacing: '1px' }}>
              SELECT A STATION<br /><span style={{ fontSize: '9px', marginTop: '8px', display: 'block' }}>Click a station card or schematic marker</span>
            </div>
          )}
        </div>

        {/* ── Row 3 Right: Fire Control ── */}
        <div className="card">
          <div className="card-header">
            <span className="card-title"><AlertTriangle size={14} />Fire Control</span>
            <span style={{ fontSize: '10px', fontFamily: 'JetBrains Mono, monospace', color: masterArm ? '#ff4466' : '#00ff88', background: masterArm ? 'rgba(255,68,102,0.1)' : 'rgba(0,255,136,0.1)', padding: '2px 10px', borderRadius: '4px', letterSpacing: '1px' }}>
              {masterArm ? '● ARMED' : '○ SAFE'}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '10px', color: '#555566', fontFamily: 'JetBrains Mono, monospace', letterSpacing: '1px', marginBottom: '2px' }}>ENGAGEMENT DATA</div>
            {[
              ['Platform Alt', pos?.alt != null ? `${pos.alt.toFixed(0)} m AGL` : '—'],
              ['Platform Hdg', vel?.heading != null ? `${vel.heading.toFixed(1)}°` : '—'],
              ['Platform Spd', vel?.speed != null ? `${vel.speed.toFixed(1)} m/s` : '—'],
              ['Target Lat',   pos?.lat?.toFixed(5) ?? '—'],
              ['Target Lon',   pos?.lon?.toFixed(5) ?? '—'],
              ['Weapon Sel.',  selected ? `STA ${selected.id} · ${selected.type}` : 'NONE'],
            ].map(([lbl, val]) => (
              <div className="sensor-value" key={lbl}>
                <span className="label">{lbl}</span>
                <span className="value" style={{ color: lbl === 'Weapon Sel.' && selected ? '#ffaa00' : '#00d4ff' }}>{val}</span>
              </div>
            ))}

            {/* Interlock status */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '4px' }}>
              {[
                ['Master Arm', masterArm],
                ['Station Sel.', !!selected],
                ['Station Ready', selected?.status === 'READY'],
                ['Geofence OK', !data?.geofence?.breached],
              ].map(([lbl, ok]) => (
                <div key={lbl} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 8px', background: 'var(--bg-tertiary)', borderRadius: '5px', fontSize: '10px', fontFamily: 'JetBrains Mono, monospace' }}>
                  <span style={{ color: '#6666aa' }}>{lbl}</span>
                  <span style={{ color: ok ? '#00ff88' : '#ff4466' }}>{ok ? '✓' : '✗'}</span>
                </div>
              ))}
            </div>

            <button
              disabled={fireDisabled}
              onClick={handleFire}
              style={{
                marginTop: '6px', padding: '18px', borderRadius: '8px',
                fontFamily: 'JetBrains Mono, monospace', fontWeight: '700', fontSize: '14px', letterSpacing: '2px',
                cursor: fireDisabled ? 'not-allowed' : 'pointer', transition: 'all 0.15s ease',
                background: confirmFire ? 'rgba(255,68,102,0.3)' : fireDisabled ? 'rgba(60,60,70,0.2)' : 'rgba(255,68,102,0.15)',
                border: `2px solid ${confirmFire ? '#ff4466' : fireDisabled ? '#333' : 'rgba(255,68,102,0.6)'}`,
                color: confirmFire ? '#ff4466' : fireDisabled ? '#444' : '#ff8888',
                boxShadow: confirmFire ? '0 0 28px rgba(255,68,102,0.45)' : 'none',
                animation: confirmFire ? 'warning-pulse 0.75s infinite' : 'none',
              }}>
              {confirmFire ? '⚠ CONFIRM RELEASE' : 'WEAPON RELEASE'}
            </button>
            {confirmFire && (
              <button className="control-btn" onClick={() => setConfirmFire(false)} style={{ fontSize: '12px', letterSpacing: '1px' }}>
                ABORT
              </button>
            )}

            {/* Event Log */}
            {log.length > 0 && (
              <div style={{ marginTop: '8px', padding: '8px', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>
                <div style={{ fontSize: '9px', color: '#555566', fontFamily: 'JetBrains Mono, monospace', letterSpacing: '1px', marginBottom: '6px' }}>RELEASE LOG</div>
                {log.map((entry, i) => (
                  <div key={i} style={{ fontSize: '10px', fontFamily: 'JetBrains Mono, monospace', color: i === 0 ? '#ff8888' : '#555566', marginBottom: '2px' }}>{entry}</div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── TARGET SELECTION ────────────────────────────────────────────────────────

const AVIANO_LAT = 46.0317;
const AVIANO_LON = 12.5955;
const MAX_RANGE_KM = 11000;
const CRUISE_SPEED_KMH = 324;   // 90 m/s
const FUEL_FLOW_LH = 675;        // L/h cruise

const PRESET_TARGETS = {
  'Europe': [
    { name: 'Rome',     lat: 41.9028, lon: 12.4964 },
    { name: 'Madrid',   lat: 40.4168, lon: -3.7038 },
    { name: 'London',   lat: 51.5074, lon: -0.1278 },
    { name: 'Paris',    lat: 48.8566, lon:  2.3522 },
    { name: 'Berlin',   lat: 52.5200, lon: 13.4050 },
    { name: 'Kyiv',     lat: 50.4501, lon: 30.5234 },
    { name: 'Moscow',   lat: 55.7558, lon: 37.6173 },
    { name: 'Athens',   lat: 37.9838, lon: 23.7275 },
  ],
  'Middle East': [
    { name: 'Istanbul', lat: 41.0082, lon: 28.9784 },
    { name: 'Ankara',   lat: 39.9334, lon: 32.8597 },
    { name: 'Damascus', lat: 33.5138, lon: 36.2765 },
    { name: 'Baghdad',  lat: 33.3152, lon: 44.3661 },
    { name: 'Tehran',   lat: 35.6892, lon: 51.3890 },
    { name: 'Riyadh',   lat: 24.6877, lon: 46.7219 },
    { name: 'Dubai',    lat: 25.2048, lon: 55.2708 },
    { name: 'Aden',     lat: 12.7797, lon: 45.0365 },
  ],
  'Africa': [
    { name: 'Tripoli',  lat: 32.8872, lon: 13.1913 },
    { name: 'Cairo',    lat: 30.0444, lon: 31.2357 },
    { name: 'Tunis',    lat: 36.8190, lon: 10.1658 },
    { name: 'Algiers',  lat: 36.7372, lon:  3.0869 },
    { name: 'Khartoum', lat: 15.5007, lon: 32.5599 },
    { name: 'Nairobi',  lat: -1.2921, lon: 36.8219 },
    { name: 'Mogadishu',lat:  2.0469, lon: 45.3182 },
  ],
  'Central Asia': [
    { name: 'Kabul',    lat: 34.5553, lon: 69.2075 },
    { name: 'Islamabad',lat: 33.7294, lon: 73.0931 },
    { name: 'Karachi',  lat: 24.8607, lon: 67.0011 },
    { name: 'New Delhi',lat: 28.6139, lon: 77.2090 },
    { name: 'Mumbai',   lat: 19.0760, lon: 72.8777 },
    { name: 'Tashkent', lat: 41.2995, lon: 69.2401 },
  ],
  'East Asia': [
    { name: 'Beijing',  lat: 39.9042, lon: 116.4074 },
    { name: 'Seoul',    lat: 37.5665, lon: 126.9780 },
    { name: 'Tokyo',    lat: 35.6762, lon: 139.6503 },
    { name: 'Shanghai', lat: 31.2304, lon: 121.4737 },
    { name: 'Pyongyang',lat: 39.0194, lon: 125.7381 },
    { name: 'Taipei',   lat: 25.0330, lon: 121.5654 },
  ],
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 +
    Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180) * Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function bearingDeg(lat1, lon1, lat2, lon2) {
  const φ1 = lat1 * Math.PI / 180, φ2 = lat2 * Math.PI / 180;
  const dL = (lon2 - lon1) * Math.PI / 180;
  const y = Math.sin(dL) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(dL);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function MapClickHandler({ onMapClick }) {
  useMapEvents({ click(e) { onMapClick(e.latlng.lat, e.latlng.lng); } });
  return null;
}

function FlyToLocation({ target }) {
  const map = useMap();
  const prevRef = useRef(null);
  useEffect(() => {
    if (target && target !== prevRef.current) {
      prevRef.current = target;
      map.flyTo([target.lat, target.lon], 9, { duration: 1.5 });
    }
  }, [target, map]);
  return null;
}

function TargetPage({ data, onSend }) {
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [lockedTarget, setLockedTarget] = useState(null);
  const [activeRegion, setActiveRegion] = useState('Europe');
  const [outOfRangeAlert, setOutOfRangeAlert] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [mapFlyTo, setMapFlyTo] = useState(null);

  const fuel = data?.fuel || { quantity: 22950, capacity: 22950 };
  const fuelAvail = fuel.quantity ?? 22950;
  const missionActive  = data?.navigation?.direct_to ?? false;
  const missionName    = data?.navigation?.mission_target_name ?? '';
  const distToTarget   = data?.navigation?.distance_to_target ?? null;

  const doSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearchLoading(true);
    setSearchResults([]);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(searchQuery)}&format=json&limit=6`,
        { headers: { 'Accept-Language': 'en' } }
      );
      const json = await resp.json();
      setSearchResults(json);
    } catch (e) {}
    setSearchLoading(false);
  };

  const selectSearchResult = (r) => {
    const lat = parseFloat(r.lat);
    const lon = parseFloat(r.lon);
    const name = r.display_name.split(',').slice(0, 2).join(', ').trim();
    const fly = { lat, lon };
    handleSelect({ name, lat, lon });
    setMapFlyTo(fly);
    setSearchResults([]);
    setSearchQuery('');
  };

  const handleSelect = (t) => {
    const dist = haversineKm(AVIANO_LAT, AVIANO_LON, t.lat, t.lon);
    const target = { ...t, dist };
    setSelectedTarget(target);
    if (dist > MAX_RANGE_KM) {
      setOutOfRangeAlert(true);
      setTimeout(() => setOutOfRangeAlert(false), 4000);
    } else {
      setOutOfRangeAlert(false);
    }
  };

  const handleMapClick = (lat, lon) => {
    const dist = haversineKm(AVIANO_LAT, AVIANO_LON, lat, lon);
    const target = { name: `Custom (${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E)`, lat, lon, dist };
    setSelectedTarget(target);
    if (dist > MAX_RANGE_KM) {
      setOutOfRangeAlert(true);
      setTimeout(() => setOutOfRangeAlert(false), 4000);
    } else {
      setOutOfRangeAlert(false);
    }
  };

  const inRange   = selectedTarget ? selectedTarget.dist <= MAX_RANGE_KM : false;
  const etaH      = selectedTarget ? selectedTarget.dist / CRUISE_SPEED_KMH : 0;
  const fuelNeeded = selectedTarget ? etaH * FUEL_FLOW_LH : 0;
  const bearing   = selectedTarget ? bearingDeg(AVIANO_LAT, AVIANO_LON, selectedTarget.lat, selectedTarget.lon) : 0;
  const fuelOk    = fuelNeeded <= fuelAvail;

  const avianoIcon = L.divIcon({
    className: '',
    html: '<div style="width:26px;height:26px;background:#ffaa00;border:2px solid white;border-radius:4px;box-shadow:0 0 16px #ffaa00;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:900;color:#000;font-family:monospace;">AB</div>',
    iconSize: [26, 26], iconAnchor: [13, 13]
  });
  const tgtIcon = L.divIcon({
    className: '',
    html: `<div style="width:22px;height:22px;background:transparent;border:2px solid ${inRange ? '#ff4466' : '#ff4466'};border-radius:50%;box-shadow:0 0 12px #ff4466;"></div>`,
    iconSize: [22, 22], iconAnchor: [11, 11]
  });

  const aviano = [AVIANO_LAT, AVIANO_LON];

  return (
    <div className="page-content target-page">

      {/* Out-of-range alert */}
      {outOfRangeAlert && (
        <div style={{
          position: 'absolute', top: '12px', left: '50%', transform: 'translateX(-50%)',
          zIndex: 9999, display: 'flex', alignItems: 'center', gap: '10px',
          padding: '12px 28px', borderRadius: '10px', whiteSpace: 'nowrap',
          background: 'rgba(255,68,102,0.18)', border: '2px solid #ff4466',
          boxShadow: '0 0 30px rgba(255,68,102,0.5)',
          fontFamily: 'JetBrains Mono, monospace', fontSize: '13px',
          fontWeight: 700, letterSpacing: '2px', color: '#ff4466',
          animation: 'warning-pulse 0.7s infinite',
        }}>
          <AlertTriangle size={18}/> OUT OF RANGE — DESTINATION EXCEEDS 11,000 km
        </div>
      )}

      {/* Active mission banner */}
      {missionActive && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: '12px',
          padding: '8px 16px', borderRadius: '8px',
          background: 'rgba(0,255,136,0.08)', border: '1px solid rgba(0,255,136,0.4)',
          fontFamily: 'JetBrains Mono, monospace', fontSize: '11px', color: '#00ff88',
          letterSpacing: '1px', flexShrink: 0,
        }}>
          <span style={{ animation: 'blink 1s infinite', fontSize: '16px' }}>●</span>
          MISSION ACTIVE →&nbsp;<strong>{missionName.toUpperCase()}</strong>
          {distToTarget != null && (
            <span style={{ marginLeft: 'auto', color: '#00d4ff' }}>
              {(distToTarget / 1000).toFixed(1)} km remaining
            </span>
          )}
        </div>
      )}

      {/* Map */}
      <div className="target-map">
        <MapContainer center={aviano} zoom={3} style={{ height: '100%', width: '100%' }}>
          <TileLayer attribution='&copy; OpenStreetMap' url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png" />
          <MapClickHandler onMapClick={handleMapClick} />
          <FlyToLocation target={mapFlyTo} />
          <Circle center={aviano} radius={MAX_RANGE_KM * 1000}
            pathOptions={{ color: '#00d4ff', fillOpacity: 0.04, weight: 2, dashArray: '10, 6' }} />
          <Marker position={aviano} icon={avianoIcon}>
            <Popup><div style={{color:'#000'}}><strong>Aviano AB</strong><br/>Home Base<br/>46.0317°N 12.5955°E</div></Popup>
          </Marker>
          {selectedTarget && (
            <>
              <Marker position={[selectedTarget.lat, selectedTarget.lon]} icon={tgtIcon}>
                <Popup><div style={{color:'#000'}}><strong>{selectedTarget.name}</strong><br/>{selectedTarget.dist.toFixed(0)} km from Aviano</div></Popup>
              </Marker>
              <Polyline
                positions={[aviano, [selectedTarget.lat, selectedTarget.lon]]}
                pathOptions={{ color: inRange ? '#00ff88' : '#ff4466', weight: 2, dashArray: '8, 5', opacity: 0.85 }}
              />
            </>
          )}
        </MapContainer>
      </div>

      {/* Bottom panel */}
      <div className="target-bottom">

        {/* Preset target list */}
        <div className="card target-list">
          <div className="card-header"><span className="card-title"><Target size={14} />Select Target</span></div>

          {/* Geocoding search */}
          <div style={{ position: 'relative', marginBottom: '10px' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') doSearch(); if (e.key === 'Escape') setSearchResults([]); }}
                placeholder="Search any location…"
                style={{
                  flex: 1, background: 'var(--bg-tertiary)', border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: '5px', padding: '6px 10px', color: '#e0e0e0',
                  fontFamily: 'JetBrains Mono, monospace', fontSize: '11px', outline: 'none',
                }}
              />
              <button className="control-btn" style={{ padding: '6px 10px', minWidth: '36px' }} onClick={doSearch}>
                {searchLoading ? '…' : <Search size={12} />}
              </button>
            </div>
            {searchResults.length > 0 && (
              <div style={{
                position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 1000,
                background: '#12121e', border: '1px solid rgba(255,255,255,0.15)',
                borderRadius: '6px', maxHeight: '220px', overflowY: 'auto',
                boxShadow: '0 8px 24px rgba(0,0,0,0.7)',
              }}>
                {searchResults.map((r, i) => {
                  const lat = parseFloat(r.lat);
                  const lon = parseFloat(r.lon);
                  const dist = haversineKm(AVIANO_LAT, AVIANO_LON, lat, lon);
                  const ok = dist <= MAX_RANGE_KM;
                  return (
                    <div key={i} onClick={() => selectSearchResult(r)}
                      style={{
                        padding: '8px 12px', cursor: 'pointer',
                        borderBottom: '1px solid rgba(255,255,255,0.05)',
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.07)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '11px', color: '#e0e0e0' }}>
                        {r.display_name.split(',').slice(0, 3).join(', ')}
                      </div>
                      <div style={{ fontSize: '10px', color: ok ? '#00ff88' : '#ff4466', marginTop: '2px' }}>
                        {dist.toFixed(0)} km {ok ? '✓' : '✗ OUT OF RANGE'}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '10px' }}>
            {Object.keys(PRESET_TARGETS).map(r => (
              <button key={r} className={`control-btn ${activeRegion === r ? 'active' : ''}`}
                style={{ fontSize: '10px', padding: '4px 8px' }}
                onClick={() => setActiveRegion(r)}>{r}</button>
            ))}
          </div>
          <div className="target-grid">
            {PRESET_TARGETS[activeRegion].map(t => {
              const d = haversineKm(AVIANO_LAT, AVIANO_LON, t.lat, t.lon);
              const ok = d <= MAX_RANGE_KM;
              const sel = selectedTarget?.name === t.name;
              return (
                <div key={t.name} onClick={() => handleSelect(t)}
                  style={{
                    padding: '8px 10px', borderRadius: '6px', cursor: 'pointer',
                    background: sel ? 'rgba(0,212,255,0.12)' : 'var(--bg-tertiary)',
                    border: `1px solid ${sel ? '#00d4ff' : ok ? 'rgba(0,255,136,0.25)' : 'rgba(255,68,102,0.2)'}`,
                    transition: 'all 0.15s',
                  }}>
                  <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '12px', color: sel ? '#00d4ff' : '#e0e0e0', fontWeight: sel ? 700 : 400 }}>{t.name}</div>
                  <div style={{ fontSize: '10px', marginTop: '2px', color: ok ? '#00ff88' : '#ff4466' }}>{d.toFixed(0)} km {ok ? '✓' : '✗'}</div>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: '8px', fontSize: '10px', color: '#555566', fontFamily: 'JetBrains Mono, monospace', textAlign: 'center' }}>
            or click on the map for a custom target
          </div>
        </div>

        {/* Mission data */}
        <div className="card target-mission">
          <div className="card-header"><span className="card-title"><Navigation2 size={14} />Mission Data</span></div>
          {selectedTarget ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              <div style={{ padding: '10px 14px', background: 'var(--bg-tertiary)', borderRadius: '8px', borderLeft: `3px solid ${inRange ? '#00d4ff' : '#ff4466'}` }}>
                <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '15px', fontWeight: 700, color: inRange ? '#00d4ff' : '#ff4466' }}>{selectedTarget.name}</div>
                <div style={{ fontSize: '10px', color: '#8888aa', marginTop: '3px' }}>
                  {selectedTarget.lat.toFixed(4)}°N &nbsp;{selectedTarget.lon.toFixed(4)}°E
                </div>
              </div>

              <SVal label="Distance"        value={`${selectedTarget.dist.toFixed(0)} km`}  color={inRange ? '#00ff88' : '#ff4466'} />
              <SVal label="Bearing (QDR)"   value={`${bearing.toFixed(1)}°`}                color="#00d4ff" />
              <SVal label="Cruise Altitude" value="12,200 m"                                color="#aa66ff" />
              <SVal label="Cruise Speed"    value="324 km/h"                               color="#00d4ff" />
              <SVal label="ETA"             value={etaH >= 1 ? `${Math.floor(etaH)}h ${Math.round((etaH%1)*60)}min` : `${Math.round(etaH*60)} min`} color="#ffaa00" />
              <SVal label="Fuel Required"   value={`${fuelNeeded.toFixed(0)} L`}           color={fuelOk ? '#00ff88' : '#ff4466'} />
              <SVal label="Fuel on Board"   value={`${fuelAvail.toFixed(0)} L`}            color="#00d4ff" />
              <SVal label="Fuel Margin"     value={`${(fuelAvail - fuelNeeded).toFixed(0)} L`} color={(fuelAvail-fuelNeeded)>0 ? '#00ff88' : '#ff4466'} />
              <SVal label="Status"          value={inRange ? '✓ IN RANGE' : '✗ OUT OF RANGE'} color={inRange ? '#00ff88' : '#ff4466'} />

              <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                <button
                  className={`control-btn ${inRange && fuelOk ? 'active' : ''}`}
                  style={{
                    flex: 1,
                    opacity: (inRange && fuelOk) ? 1 : 0.35,
                    borderColor: (inRange && fuelOk) ? '#00ff88' : undefined,
                    color:       (inRange && fuelOk) ? '#00ff88' : undefined,
                  }}
                  disabled={!inRange || !fuelOk}
                  onClick={() => {
                    setLockedTarget(selectedTarget);
                    if (onSend) onSend('set_target', {
                      lat: selectedTarget.lat,
                      lon: selectedTarget.lon,
                      name: selectedTarget.name,
                    });
                  }}>
                  <Crosshair size={14} /> LAUNCH MISSION
                </button>
                <button className="control-btn" style={{ flex: 1 }}
                  onClick={() => {
                    setSelectedTarget(null); setLockedTarget(null); setOutOfRangeAlert(false);
                    if (missionActive && onSend) onSend('rtl', {});
                  }}>
                  {missionActive ? 'ABORT / RTL' : 'CLEAR'}
                </button>
              </div>

              {lockedTarget && lockedTarget.name === selectedTarget.name && (
                <div style={{ padding: '8px', background: 'rgba(0,255,136,0.08)', border: '1px solid rgba(0,255,136,0.3)', borderRadius: '6px', fontFamily: 'JetBrains Mono, monospace', fontSize: '10px', color: '#00ff88', letterSpacing: '1px', textAlign: 'center' }}>
                  ✓ MISSION LAUNCHED — {lockedTarget.name.toUpperCase()}
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: '20px', textAlign: 'center', color: '#444455', fontFamily: 'JetBrains Mono, monospace', fontSize: '11px', letterSpacing: '1px' }}>
              SELECT A TARGET<br />
              <span style={{ fontSize: '9px', marginTop: '8px', display: 'block' }}>Choose from the list or click on the map</span>
              <div style={{ marginTop: '16px', fontSize: '10px', color: '#555566', lineHeight: '1.9', textAlign: 'left' }}>
                <div>▸ Home Base: <span style={{ color: '#ffaa00' }}>Aviano AB</span></div>
                <div>▸ Max Range: <span style={{ color: '#00d4ff' }}>11,000 km</span></div>
                <div>▸ Altitude: <span style={{ color: '#aa66ff' }}>12,200 m</span></div>
                <div>▸ Fuel: <span style={{ color: '#00ff88' }}>22,950 L JP-8</span></div>
                <div>▸ Speed: <span style={{ color: '#00d4ff' }}>324 km/h</span></div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function HistoryPage({ data }) {
  const history = data?.mission_history || [];

  const fmtDuration = (s) => {
    if (!s) return '—';
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${sec}s`;
    return `${sec}s`;
  };

  const fmtDate = (ts) => {
    if (!ts) return '—';
    const d = new Date(ts * 1000);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="page-content" style={{ padding: '24px', overflowY: 'auto' }}>
      <div style={{ maxWidth: '900px', margin: '0 auto' }}>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '20px' }}>
          <Clock size={20} color="#00d4ff" />
          <h2 style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '14px', letterSpacing: '3px', color: '#00d4ff', margin: 0 }}>
            MISSION HISTORY
          </h2>
          <span style={{ marginLeft: 'auto', fontFamily: 'JetBrains Mono, monospace', fontSize: '11px', color: '#555566' }}>
            {history.length} record{history.length !== 1 ? 's' : ''}
          </span>
        </div>

        {history.length === 0 ? (
          <div style={{
            padding: '60px 20px', textAlign: 'center',
            fontFamily: 'JetBrains Mono, monospace', fontSize: '12px',
            color: '#444455', letterSpacing: '2px', border: '1px solid rgba(255,255,255,0.06)',
            borderRadius: '10px',
          }}>
            NO MISSIONS RECORDED<br />
            <span style={{ fontSize: '10px', marginTop: '8px', display: 'block', color: '#333344' }}>
              Completed missions will appear here
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {history.map((m, i) => {
              const completed = m.status === 'COMPLETED';
              const statusColor = completed ? '#00ff88' : '#ff4466';
              return (
                <div key={i} style={{
                  padding: '16px 20px', borderRadius: '10px',
                  background: 'var(--bg-secondary)',
                  border: `1px solid ${completed ? 'rgba(0,255,136,0.2)' : 'rgba(255,68,102,0.2)'}`,
                  display: 'grid', gridTemplateColumns: '1fr auto',
                  gap: '12px', alignItems: 'start',
                }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                      <span style={{
                        fontFamily: 'JetBrains Mono, monospace', fontSize: '13px',
                        fontWeight: 700, color: completed ? '#e0e0e0' : '#aa8888',
                      }}>{m.name}</span>
                      <span style={{
                        padding: '2px 8px', borderRadius: '4px', fontSize: '9px',
                        fontFamily: 'JetBrains Mono, monospace', fontWeight: 700,
                        letterSpacing: '1px', color: statusColor,
                        border: `1px solid ${statusColor}`,
                        background: completed ? 'rgba(0,255,136,0.08)' : 'rgba(255,68,102,0.08)',
                      }}>{m.status}</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                      {[
                        { label: 'Date',     value: fmtDate(m.start_time) },
                        { label: 'Duration', value: fmtDuration(m.duration_s) },
                        { label: 'Distance', value: m.distance_km != null ? `${m.distance_km} km` : '—' },
                        { label: 'Fuel Used', value: m.fuel_used != null ? `${m.fuel_used.toFixed(0)} L` : '—' },
                      ].map(({ label, value }) => (
                        <div key={label}>
                          <div style={{ fontSize: '9px', color: '#555566', fontFamily: 'JetBrains Mono, monospace', letterSpacing: '1px', marginBottom: '2px' }}>{label.toUpperCase()}</div>
                          <div style={{ fontSize: '11px', color: '#aaaacc', fontFamily: 'JetBrains Mono, monospace' }}>{value}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontFamily: 'JetBrains Mono, monospace', fontSize: '10px', color: '#445566' }}>
                    {m.target_lat?.toFixed(4)}°N<br />{m.target_lon?.toFixed(4)}°E
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function App() {
  const { data, connected, send } = useWebSocket(WS_URL);
  const [telemetryHistory, addTelemetry] = useHistory(100);
  const [currentPage, setCurrentPage] = useState('telemetry');
  useEffect(() => { 
    if (data && data.position?.alt !== undefined) {
      addTelemetry({ 
        time: data.flight_time || 0, 
        lat: data.position?.lat || 0, 
        lon: data.position?.lon || 0, 
        alt: data.position?.alt || 0, 
        speed: data.velocity?.speed || 0 
      });
    }
  }, [data, addTelemetry]);
  const handleCommand = (action) => { if (send) send(action); };
  const pages = [
    { id: 'telemetry',  label: 'Telemetry',  icon: LayoutDashboard },
    { id: 'navigation', label: 'Navigation', icon: Map },
    { id: 'controls',   label: 'Controls',   icon: Settings },
    { id: 'weapons',    label: 'Weapons',    icon: Target },
    { id: 'target',     label: 'Target',     icon: Crosshair },
    { id: 'history',    label: 'History',    icon: Clock },
  ];
  return (
    <div className="app">
      <header className="header"><div className="header-title"><Cpu size={24} color="#00d4ff"/><h1>Drone PLC</h1><div className="header-mission-info"><span className="mission-drone-type"><Plane size={14}/>MQ-9B SkyGuardian</span><span className="mission-date"><Calendar size={14}/>{new Date().toLocaleDateString('it-IT', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })} — {new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span></div></div><div className="header-status"><div className="connection-status" style={{border: connected ? '1px solid #00ff88' : '1px solid #ff4466'}}><span className={`status-dot ${connected ? 'connected' : 'disconnected'}`}/><span>{connected ? 'ONLINE' : 'OFFLINE'}</span></div><div className="connection-status"><span style={{color:'#00ff88'}}>{data?.position?.lat?.toFixed(5)}</span></div><div className="connection-status"><span style={{color:'#aa66ff'}}>{data?.position?.lon?.toFixed(5)}</span></div><div className="connection-status"><span style={{color:'#00ff88'}}>{data?.position?.alt?.toFixed(0)}m</span></div></div></header>
      <nav className="page-nav">{pages.map(page => { const Icon = page.icon; return (<button key={page.id} className={`nav-btn ${page.id === 'weapons' ? 'weapons' : ''} ${currentPage === page.id ? 'active' : ''}`} onClick={() => setCurrentPage(page.id)}><Icon size={18}/><span>{page.label}</span></button>); })}</nav>
      <main className="main-view">
        {currentPage === 'telemetry'  && <TelemetryPage data={data}/>}
        {currentPage === 'navigation' && <NavigationPage data={data} telemetryHistory={telemetryHistory} onSend={send}/>}
        {currentPage === 'controls'   && <ControlsPage data={data} onCommand={handleCommand}/>}
        {currentPage === 'weapons'    && <WeaponsPage data={data}/>}
        {currentPage === 'target'     && <TargetPage data={data} onSend={send}/>}
        {currentPage === 'history'    && <HistoryPage data={data}/>}
      </main>
    </div>
  );
}
export default App;
