| Pulsante | Comportamento |
|----------|---------------|
| Arm | Arma il drone a terra (motori in idle). Non decolla automaticamente |
| Disarm | A terra: disarma normalmente. In volo: EMERGENCY DISARM — taglia i motori, attiva failsafe, atterraggio forzato |
| Takeoff | Solo se armato e a terra. Sale a 50m in ALT_HOLD. Non funziona se già in volo |
| Land | Sequenza realistica: decelera gradualmente, 3 m/s sopra 20m, 1.5 m/s tra 5-20m, 0.5 m/s sotto 5m. Touchdown → disarma |
| RTL | Torna a home con altitudine di sicurezza. Auto-land quando a 200m da casa |
| Auto | Trova il waypoint più vicino e riprende la missione da lì (non ricomincia da WP1) |
| Set Home | Imposta la posizione attuale come home |

  1. Banner SIMULATION ONLY in rosso in cima

  2. System Overview (full-width):
  - Ready Stations: 3 / 6
  - Safe Stations: 2
  - Payload on board
  - Pulsante MASTER SAFE / MASTER ARM (animato in rosso quando armato)

  3. Weapons Loadout con schematica SVG del MQ-9B SkyGuardian:
  - Fusoliera, ali, coda a V, pod ottico nasale
  - 6 marker sulle ali colorati per stato: verde = READY, arancio = SAFE, grigio = EXPENDED
  - Cliccabili sul disegno o sulle card sotto

  6 stazioni con armamento reale MQ-9B:

  ┌─────┬───────────┬──────────────────────┬──────────────┐
  │ Sta │ Posizione │         Arma         │     Tipo     │
  ├─────┼───────────┼──────────────────────┼──────────────┤
  │ 1   │ L-INBD    │ GBU-12 Paveway II    │ LGB laser    │
  ├─────┼───────────┼──────────────────────┼──────────────┤
  │ 2   │ L-MID     │ AGM-114R Hellfire II │ ATGM         │
  ├─────┼───────────┼──────────────────────┼──────────────┤
  │ 3   │ L-OUTBD   │ AGM-114R Hellfire II │ ATGM         │
  ├─────┼───────────┼──────────────────────┼──────────────┤
  │ 4   │ R-OUTBD   │ AGM-114R Hellfire II │ EXPENDED     │
  ├─────┼───────────┼──────────────────────┼──────────────┤
  │ 5   │ R-MID     │ AGM-114M Hellfire II │ Blast-frag   │
  ├─────┼───────────┼──────────────────────┼──────────────┤
  │ 6   │ R-INBD    │ GBU-38 JDAM          │ GPS/INS bomb │
  └─────┴───────────┴──────────────────────┴──────────────┘

  4. Weapon Details — descriz. tecnica, guida, fuze, range max, ARM/SAFE per singola stazione

  5. Fire Control — engagement data live dalla telemetria, 4 interlock (Master Arm, Station Sel., Station Ready, Geofence OK), pulsante WEAPON RELEASE con doppia conferma obbligatoria + Release Log con timestamp

  ┌──────────────────────┬──────────────────────────────────────────────────────────────────────────────────────────────┐
  │         Card         │                                             Dati                                             │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Battery              │ Voltage, Current, Used mAh, Capacity, Cell Temp, Power (W)                                   │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Flight Status        │ Mode badge, ARMED/DISARMED, State, Flight Time HH:MM:SS, Speed, Heading, Dist. Traveled, V/S │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Engine — TPE331-10GD │ EGT (°C, con colore rosso >750°C), RPM %, Torque %, Oil Temp, Oil Pressure PSI, Status       │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Fuel — JP-8          │ Quantity (kg) con barra, Flow rate kg/h, Consumed, Endurance stimata in ore                  │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Air Data             │ IAS, TAS, Mach number, Vertical Speed, Density Altitude, Baro Alt                            │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Signal & Datalink    │ RSSI dBm, Link Quality, Modalità SATCOM/LOS, Latenza ms, DL/UL kbps, Packet Loss %           │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ GPS                  │ Fix type (3D/2D/No), Satelliti, HDOP, Ground Speed, Lat/Lon live                             │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Temperature          │ Internal, External, Battery, Engine Oil, Motor Avg, EGT                                      │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Electrical 28V DC    │ Bus Voltage, Generator Load %, Avionics Current A, Total Power W                             │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Environment          │ Wind Speed/Dir (con punto cardinale), Gusts, Humidity, Icing Risk (LOW/MEDIUM/HIGH), QNH     │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Attitude             │ Roll, Pitch, Yaw, Heading, Vx, Vy                                                            │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ IMU                  │ Accel X/Y/Z, Gyro X/Y/Z, Magnetometer X/Y/Z                                                  │
  ├──────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────┤
  │ Motors 4×            │ Per ogni motore: RPM, Throttle %, Temperature con soglia di allarme                          │
  └──────────────────────┴──────────────────────────────────────────────────────────────────────────────────────────────┘
