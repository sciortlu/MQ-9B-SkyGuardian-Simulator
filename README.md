# MQ-9B SkyGuardian High-Fidelity Simulator

⚠️ **SIMULATION ONLY - NOT FOR OPERATIONAL USE** ⚠️
*This software is a professional-grade simulation intended for educational and testing purposes.*

## 🛩 Overview
The MQ-9B SkyGuardian Simulator is a microservices-based platform designed to replicate the flight dynamics, Stores Management System (SMS), and telemetry of the General Atomics MQ-9B RPA. It features a high-performance Python PLC backend and a real-time Nginx/Web-based Ground Control Station (GCS).

---

## 🎮 Flight Operations & Behavior

| Button | Behavior |
| :--- | :--- |
| **Arm** | Arms the drone on the ground (engines at idle). Does not trigger auto-takeoff. |
| **Disarm** | **On Ground:** Standard disarm. **In Flight:** EMERGENCY DISARM — Immediate engine cut, triggers failsafe and forced landing. |
| **Takeoff** | Functional only if Armed and on ground. Climbs to 50m in `ALT_HOLD` mode. Disabled if already airborne. |
| **Land** | Realistic landing sequence: Gradual deceleration, 3 m/s above 20m, 1.5 m/s between 5-20m, 0.5 m/s below 5m. Touchdown triggers auto-disarm. |
| **RTL** | Return To Launch with safety altitude. Automatic landing sequence starts 200m from Home. |
| **Auto** | Resumes mission from the nearest waypoint (does not restart from WP1). |
| **Set Home** | Sets current coordinates as the new Home position. |

---

## 🛡 System Overview & Store Management (SMS)
The interface features a full-width system status bar:
*   **Ready Stations:** 3 / 6 | **Safe Stations:** 2 | **Payload Detected**
*   **Master Arm Logic:** Animated Red **MASTER ARM** / Green **MASTER SAFE** toggle.

### Weapons Loadout (MQ-9B Schematic)
The simulator includes an interactive SVG schematic of the MQ-9B (Fuselage, Wings, V-Tail, Nose EO/IR Pod).
*   **Wing Markers:** 6 clickable stations color-coded by state:
    *   🟢 **GREEN:** READY
    *   🟠 **ORANGE:** SAFE
    *   ⚪ **GREY:** EXPENDED

| Sta | Position | Weapon | Type |
| :--- | :--- | :--- | :--- |
| 1 | L-INBD | GBU-12 Paveway II | LGB Laser Guided Bomb |
| 2 | L-MID | AGM-114R Hellfire II | ATGM (Multi-purpose) |
| 3 | L-OUTBD | AGM-114R Hellfire II | ATGM (Multi-purpose) |
| 4 | R-OUTBD | AGM-114R Hellfire II | **EXPENDED** |
| 5 | R-MID | AGM-114M Hellfire II | Blast-Fragmentation |
| 6 | R-INBD | GBU-38 JDAM | GPS/INS Guided Bomb |

---

## 🎯 Fire Control System (FCS)
*   **Engagement Data:** Live telemetry integration for targeting.
*   **4-Stage Interlock:** Weapon release requires: `Master Arm ON` + `Station Selected` + `Station Ready` + `Geofence OK`.
*   **Weapon Release:** Dual-confirmation mandatory trigger.
*   **Release Log:** Persistent log with high-precision timestamps for mission debriefing.

---

## 📊 Telemetry & Data Cards

| Card | Simulated Data |
| :--- | :--- |
| **Battery** | Voltage, Current, Used mAh, Capacity, Cell Temp, Power (W) |
| **Flight Status** | Mode badge, ARM/DISARM state, Flight Time, Speed, Heading, Dist. Traveled, V/S |
| **Engine (TPE331-10GD)** | EGT (°C, Warning >750°C), RPM %, Torque %, Oil Temp/Pressure, Status |
| **Fuel (JP-8)** | Quantity (kg) with visual bar, Flow rate kg/h, Consumed, Estimated Endurance |
| **Air Data** | IAS, TAS, Mach number, Vertical Speed, Density Altitude, Baro Alt |
| **Signal & Datalink** | RSSI (dBm), Link Quality, SATCOM/LOS Mode, Latency (ms), DL/UL kbps, Packet Loss |
| **GPS** | Fix type (3D/2D/No), Satellite Count, HDOP, Ground Speed, Live Lat/Lon |
| **Temperature** | Internal, External, Battery, Engine Oil, Motor Average, EGT |
| **Electrical (28V DC)** | Bus Voltage, Generator Load %, Avionics Current (A), Total Power (W) |
| **Environment** | Wind Speed/Dir (Cardinal), Gusts, Humidity, Icing Risk (LOW/MED/HIGH), QNH |
| **Attitude** | Roll, Pitch, Yaw, Heading, Vx, Vy |
| **IMU** | Accel X/Y/Z, Gyro X/Y/Z, Magnetometer X/Y/Z |
| **Motors (4×)** | Individual Motor Stats: RPM, Throttle %, Temperature with Alarm Thresholds |

---

## 🚀 Installation & Launch
1. `git clone https://github.com/sciortlu/MQ-9B-SkyGuardian-Simulator.git`
2. `cd MQ-9B-SkyGuardian-Simulator`
3. `docker-compose up --build`
4. **Web UI:** `http://localhost:3000`
