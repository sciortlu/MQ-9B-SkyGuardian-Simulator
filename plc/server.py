#!/usr/bin/env python3
"""
PLC Drone Simulator - Real-time telemetry, navigation, geofencing, failsafe
"""

import asyncio
import json
import math
import random
import time
from dataclasses import dataclass, field
from typing import List, Optional
from websockets import serve as ws_serve

# ============================================================================
# CONFIGURATION
# ============================================================================

GEOFENCE_CENTER_LAT = 46.0317  # Aviano AB
GEOFENCE_CENTER_LON = 12.5955
GEOFENCE_RADIUS_M = 11_000_000  # 11,000 km - max operational range MQ-9B

# Aviano AB to Roma flight plan (demo route, cruise at 12,200 m)
WAYPOINTS = [
    {"lat": 46.0317, "lon": 12.5955, "alt": 50,   "name": "Aviano AB (Home)"},
    {"lat": 45.9000, "lon": 13.0000, "alt": 3000,  "name": "Udine (Climb)"},
    {"lat": 45.6500, "lon": 13.7700, "alt": 8000,  "name": "Trieste (Climb)"},
    {"lat": 45.4000, "lon": 14.5000, "alt": 12200, "name": "Rijeka (Cruise)"},
    {"lat": 44.8000, "lon": 14.2000, "alt": 12200, "name": "Pula (Cruise)"},
    {"lat": 44.1000, "lon": 13.5000, "alt": 12200, "name": "Zadar (Cruise)"},
    {"lat": 43.5000, "lon": 13.2500, "alt": 12200, "name": "Ancona (Cruise)"},
    {"lat": 43.0000, "lon": 13.0000, "alt": 12200, "name": "Pescara (Cruise)"},
    {"lat": 42.3000, "lon": 13.2000, "alt": 12200, "name": "L'Aquila (Cruise)"},
    {"lat": 41.9028, "lon": 12.4964, "alt": 500,   "name": "Roma (Target)"},
]

# ============================================================================
# PLC STATE
# ============================================================================

class DroneState:
    def __init__(self):
        # Position
        self.lat = WAYPOINTS[0]["lat"]   # Aviano AB
        self.lon = WAYPOINTS[0]["lon"]
        self.alt = 0.0
        self.home_lat = WAYPOINTS[0]["lat"]
        self.home_lon = WAYPOINTS[0]["lon"]
        self.home_alt = 0.0
        
        # Velocity & Heading
        self.vx = 0.0
        self.vy = 0.0
        self.vz = 0.0
        self.speed = 0.0
        self.heading = 0.0
        self.ground_course = 0.0
        
        # Attitude
        self.roll = 0.0
        self.pitch = 0.0
        self.yaw = 0.0
        
        # Previous values for rate calculations
        self.prev_alt = 0.0
        self.prev_roll = 0.0
        self.prev_pitch = 0.0
        self.prev_heading = 0.0
        self.prev_throttle = [0, 0, 0, 0]
        self.internal_temp_target = 30.0
        self.external_temp_target = 20.0
        self.weather_drift = 0.0
        self.turbulence_intensity = 0.0
        self.motor_temp_offset = [random.uniform(-2, 2) for _ in range(4)]
        self.motor_rpm_offset = [random.uniform(-0.05, 0.05) for _ in range(4)]
        
        # Telemetry
        self.battery_voltage = 22.2  # 6S LiPo
        self.battery_current = 0.0
        self.battery_percent = 100.0
        self.battery_temp = 25.0
        self.battery_capacity_mah = 5200
        self.battery_used_mah = 0
        
        self.motor_rpm = [0, 0, 0, 0]
        self.motor_throttle = [0, 0, 0, 0]
        self.motor_temp = [25, 25, 25, 25]
        
        self.internal_temp = 35.0
        
        # Flight tracking
        self.distance_traveled = 0.0

        # Mission history
        self.mission_history = []
        self.current_mission = None
        self.external_temp = 20.0
        
        # GPS
        self.gps_satellites = 12
        self.gps_hdop = 0.8
        self.gps_fix = 3  # 3=3D fix
        self.gps_ground_speed = 0.0
        
        # Barometer
        self.baro_alt = 0.0
        self.pressure = 1013.25
        
        # IMU
        self.accel_x = 0.0
        self.accel_y = 0.0
        self.accel_z = -9.81
        self.gyro_x = 0.0
        self.gyro_y = 0.0
        self.gyro_z = 0.0
        self.mag_x = 0.0
        self.mag_y = 0.0
        self.mag_z = 0.0
        
        # Flight mode
        self.flight_mode = "STABILIZE"  # STABILIZE, ALT_HOLD, POS_HOLD, AUTO, RTL, LAND, TAKEOFF
        self.arm_state = False
        self.flight_state = "ground"  # ground, taking_off, flying, landing, hovering
        self.user_disarmed = True   # drone rimane a terra finché l'utente non sceglie un target
        
        # Navigation
        self.current_waypoint = 0
        self.target_lat = WAYPOINTS[1]["lat"]
        self.target_lon = WAYPOINTS[1]["lon"]
        self.target_alt = WAYPOINTS[1]["alt"]
        self.distance_to_target = 0.0
        self.distance_to_home = 0.0
        
        # Failsafe
        self.failsafe_active = False
        self.failsafe_reason = ""
        self.geofence_breached = False

        # Signal
        self.signal_strength = -45  # dBm
        self.link_quality = 100

        # Missione utente (target selezionato dalla UI)
        self.direct_to = False          # vola direttamente al target scelto
        self.mission_target_name = ""   # nome del target selezionato

        # Engine (Honeywell TPE331-10GD turboprop, 900 shp)
        self.engine_egt = 0.0             # Exhaust Gas Temp °C
        self.engine_rpm_pct = 0.0         # Engine RPM % of rated
        self.engine_torque_pct = 0.0      # Torque %
        self.engine_oil_temp = 30.0       # Oil temperature °C
        self.engine_oil_pressure = 0.0    # Oil pressure PSI

        # Fuel system (JP-8, MQ-9B SkyGuardian capacity 22,950 L)
        self.fuel_quantity = 22950.0      # litri rimanenti
        self.fuel_flow = 0.0              # L/h istantaneo
        self.fuel_consumed = 0.0          # L totali consumati

        # Air Data System (pitot-static)
        self.ias = 0.0                    # Indicated Air Speed m/s
        self.tas = 0.0                    # True Air Speed m/s
        self.vertical_speed = 0.0         # m/s positive=climb
        self.mach = 0.0
        self.density_alt = 0.0            # m

        # Electrical system (28V DC bus)
        self.bus_voltage = 28.0           # V
        self.generator_load = 0.0         # %
        self.avionics_current = 12.0      # A
        self.total_power = 0.0            # W

        # Datalink
        self.uplink_kbps = 8.0
        self.downlink_kbps = 45.0
        self.link_latency = 120.0         # ms round-trip
        self.link_mode = "SATCOM"
        self.packet_loss_pct = 0.0

        # Environmental
        self.wind_speed = 5.0             # m/s
        self.wind_direction = 270.0       # degrees (from west)
        self.wind_gusts = 7.0             # m/s
        self.humidity = 62.0              # %
        self.icing_risk = "LOW"
        self.qnh = 1013.25                # hPa
        self._wind_drift = 0.0
        self._humidity_drift = 0.0

        # Timestamps
        self.timestamp = time.time()
        self.flight_time = 0
        self.start_time = None
        
    def to_dict(self) -> dict:
        return {
            "timestamp": self.timestamp,
            "flight_time": self.flight_time,
            
            # Position
            "position": {
                "lat": self.lat,
                "lon": self.lon,
                "alt": self.alt,
                "home_lat": self.home_lat,
                "home_lon": self.home_lon,
                "home_alt": self.home_alt,
            },
            
            # Velocity
            "velocity": {
                "vx": self.vx,
                "vy": self.vy,
                "vz": self.vz,
                "speed": self.speed,
                "heading": self.heading,
                "ground_course": self.ground_course,
            },
            
            # Attitude
            "attitude": {
                "roll": self.roll,
                "pitch": self.pitch,
                "yaw": self.yaw,
            },
            
            # Battery
            "battery": {
                "voltage": self.battery_voltage,
                "current": self.battery_current,
                "percent": self.battery_percent,
                "temp": self.battery_temp,
                "capacity_mah": self.battery_capacity_mah,
                "used_mah": self.battery_used_mah,
            },
            
            # Motors
            "motors": {
                "rpm": self.motor_rpm,
                "throttle": self.motor_throttle,
                "temp": self.motor_temp,
            },
            
            # Temperature
            "temperature": {
                "internal": self.internal_temp,
                "external": self.external_temp,
            },
            
            # GPS
            "gps": {
                "satellites": self.gps_satellites,
                "hdop": self.gps_hdop,
                "fix": self.gps_fix,
                "ground_speed": self.gps_ground_speed,
            },
            
            # Barometer
            "barometer": {
                "alt": self.baro_alt,
                "pressure": self.pressure,
            },
            
            # IMU
            "imu": {
                "accel": {"x": self.accel_x, "y": self.accel_y, "z": self.accel_z},
                "gyro": {"x": self.gyro_x, "y": self.gyro_y, "z": self.gyro_z},
                "mag": {"x": self.mag_x, "y": self.mag_y, "z": self.mag_z},
            },
            
            # Flight
            "flight": {
                "mode": self.flight_mode,
                "state": self.flight_state,
                "armed": self.arm_state,
            },
            
            # Navigation
            "navigation": {
                "waypoint_index": self.current_waypoint,
                "waypoints": WAYPOINTS,
                "target_lat": self.target_lat,
                "target_lon": self.target_lon,
                "target_alt": self.target_alt,
                "distance_to_target": self.distance_to_target,
                "distance_to_home": self.distance_to_home,
                "direct_to": self.direct_to,
                "mission_target_name": self.mission_target_name,
            },
            
            # Geofence
            "geofence": {
                "center_lat": GEOFENCE_CENTER_LAT,
                "center_lon": GEOFENCE_CENTER_LON,
                "radius_m": GEOFENCE_RADIUS_M,
                "breached": self.geofence_breached,
            },
            
            # Failsafe
            "failsafe": {
                "active": self.failsafe_active,
                "reason": self.failsafe_reason,
            },
            
            # Signal
            "signal": {
                "strength": self.signal_strength,
                "quality": self.link_quality,
            },
            
            # Flight tracking
            "flight_tracking": {
                "distance_traveled": self.distance_traveled,
            },

            # Mission history
            "mission_history": self.mission_history,

            # Engine
            "engine": {
                "egt": round(self.engine_egt, 1),
                "rpm_pct": round(self.engine_rpm_pct, 1),
                "torque_pct": round(self.engine_torque_pct, 1),
                "oil_temp": round(self.engine_oil_temp, 1),
                "oil_pressure": round(self.engine_oil_pressure, 1),
            },

            # Fuel
            "fuel": {
                "quantity": round(self.fuel_quantity, 1),
                "flow": round(self.fuel_flow, 1),
                "consumed": round(self.fuel_consumed, 1),
                "endurance_h": round(self.fuel_quantity / self.fuel_flow, 2) if self.fuel_flow > 5 else 0.0,
                "capacity": 22950,
            },

            # Air data
            "air_data": {
                "ias": round(self.ias, 1),
                "tas": round(self.tas, 1),
                "vertical_speed": round(self.vertical_speed, 2),
                "mach": round(self.mach, 4),
                "density_alt": round(self.density_alt, 0),
            },

            # Electrical
            "electrical": {
                "bus_voltage": round(self.bus_voltage, 2),
                "generator_load": round(self.generator_load, 1),
                "avionics_current": round(self.avionics_current, 1),
                "total_power": round(self.total_power, 0),
            },

            # Datalink
            "datalink": {
                "uplink_kbps": round(self.uplink_kbps, 1),
                "downlink_kbps": round(self.downlink_kbps, 1),
                "latency_ms": round(self.link_latency, 0),
                "mode": self.link_mode,
                "packet_loss_pct": round(self.packet_loss_pct, 2),
            },

            # Environmental
            "environment": {
                "wind_speed": round(self.wind_speed, 1),
                "wind_direction": round(self.wind_direction, 1),
                "wind_gusts": round(self.wind_gusts, 1),
                "humidity": round(self.humidity, 1),
                "icing_risk": self.icing_risk,
                "qnh": round(self.qnh, 2),
            },
        }


# ============================================================================
# PLC SIMULATOR
# ============================================================================

class PLCSimulator:
    def __init__(self):
        self.state = DroneState()
        self.clients: List = []
        self.running = True
        self.command_queue = asyncio.Queue()
        try:
            with open('/app/mission_history.json', 'r') as f:
                self.state.mission_history = json.load(f)
            print(f"[HISTORY] Loaded {len(self.state.mission_history)} missions from disk")
        except Exception:
            pass
        
    async def broadcast(self):
        if not self.clients:
            return
        data = json.dumps(self.state.to_dict())
        await asyncio.gather(
            *[client.send(data) for client in self.clients],
            return_exceptions=True
        )
        
    def update_navigation(self, dt: float):
        """Navigate to current waypoint"""
        
        # Calculate distance and bearing to target
        dlat = self.state.target_lat - self.state.lat
        dlon = self.state.target_lon - self.state.lon
        dalt = self.state.target_alt - self.state.alt
        
        # Distance in meters (approximate) - use cos at midpoint lat
        # 111320 meters per degree
        mid_lat = (self.state.lat + self.state.target_lat) / 2
        self.state.distance_to_target = math.sqrt(
            (dlat * 111320) ** 2 + 
            (dlon * 111320 * math.cos(math.radians(mid_lat))) ** 2
        )
        
        # Distance to home
        dhlat = self.state.home_lat - self.state.lat
        dhlon = self.state.home_lon - self.state.lon
        mid_lat_home = (self.state.lat + self.state.home_lat) / 2
        self.state.distance_to_home = math.sqrt(
            (dhlat * 111320) ** 2 + 
            (dhlon * 111320 * math.cos(math.radians(mid_lat_home))) ** 2
        )
        
        # Bearing to target
        if self.state.distance_to_target > 1:
            self.state.ground_course = math.degrees(math.atan2(dlon, dlat))
            if self.state.ground_course < 0:
                self.state.ground_course += 360
        
        # Move towards target only if flying
        if self.state.flight_state == "flying" and self.state.distance_to_target > 1:
            # Calculate movement based on actual speed and time
            speed = 90.0  # m/s (~324 km/h, military drone cruise speed)
            move_distance = speed * dt  # meters to move this step
            
            # Don't overshoot - cap at remaining distance
            if move_distance > self.state.distance_to_target:
                move_distance = self.state.distance_to_target
            
            # Calculate unit direction vector (normalized)
            dlat = self.state.target_lat - self.state.lat
            dlon = self.state.target_lon - self.state.lon
            total_distance_deg = math.sqrt(dlat**2 + dlon**2)
            
            if total_distance_deg > 0.0001:  # Avoid division by zero
                # Convert move_distance (meters) to degrees
                lat_move_deg = move_distance / 111320
                # Ratio of how far to move along the direction vector
                move_ratio = lat_move_deg / total_distance_deg
                
                print(f"[NAV] distance_to_target={self.state.distance_to_target:.1f}m, move={move_distance:.1f}m, move_ratio={move_ratio:.6f}, dlat={dlat:.6f}")
                
                # Calculate distance moved
                old_lat, old_lon = self.state.lat, self.state.lon
                self.state.lat += dlat * move_ratio
                self.state.lon += dlon * move_ratio
                
                # Distance in this step (in meters)
                dmove_lat = (self.state.lat - old_lat) * 111320
                dmove_lon = (self.state.lon - old_lon) * 111320 * math.cos(math.radians(self.state.lat))
                step_distance = math.sqrt(dmove_lat**2 + dmove_lon**2)
                self.state.distance_traveled += step_distance
        
        # Altitude - smooth approach
        if self.state.flight_state == "flying":
            alt_diff = self.state.target_alt - self.state.alt
            self.state.alt += alt_diff * 0.1 * dt
        
        # Reached waypoint / target?
        if self.state.flight_state == "flying" and self.state.distance_to_target < 500:
            if self.state.direct_to:
                # Destinazione utente raggiunta → atterraggio autonomo sul posto
                print(f"[MISSION] Raggiunto target '{self.state.mission_target_name}' — atterraggio autonomo")
                self.state.flight_state = "landing"
                self.state.flight_mode = "LAND"
                self.state.target_alt = 0
            elif self.state.flight_mode == "AUTO":
                print(f"[WAYPOINT] Switch! current={self.state.current_waypoint}, target_lat={self.state.target_lat}")
                self.state.current_waypoint = (self.state.current_waypoint + 1) % len(WAYPOINTS)
                if self.state.current_waypoint == 0:
                    self.state.flight_mode = "RTL"
                else:
                    self.state.target_lat = WAYPOINTS[self.state.current_waypoint]["lat"]
                    self.state.target_lon = WAYPOINTS[self.state.current_waypoint]["lon"]
                    self.state.target_alt = WAYPOINTS[self.state.current_waypoint]["alt"]
                print(f"[WAYPOINT] → WP{self.state.current_waypoint}: {WAYPOINTS[self.state.current_waypoint]['name']}")
        
    def update_flight(self, dt: float):
        """Update flight physics"""
        
        if self.state.flight_state == "ground":
            # On ground: motors idle if armed, otherwise off
            # Takeoff requires explicit command (handled in handle_command)
            self.state.speed = 0
            self.state.alt = 0

        elif self.state.flight_state == "taking_off":
            # Taking off
            self.state.alt += 2.0 * dt
            self.state.speed = 2.0
            # Calculate distance to target during takeoff
            self.update_navigation(dt)
            if self.state.alt >= 10:
                self.state.flight_state = "flying"
                
        elif self.state.flight_state == "flying":
            self.state.flight_time = time.time() - self.state.start_time
            
            # Update navigation
            self.update_navigation(dt)
            
            # Speed based on actual movement + variation
            if self.state.flight_mode == "AUTO" or self.state.flight_mode == "RTL":
                actual_speed = self.state.speed
                variation = math.sin(time.time() * 2) * 12 + random.uniform(-8, 8)
                self.state.speed = max(60, min(120, actual_speed + variation * 0.3))
            else:
                self.state.speed = 5.0 + random.uniform(-1, 1)
                
            # RTL mode - climb to safe altitude then go home
            if self.state.flight_mode == "RTL":
                self.state.target_lat = self.state.home_lat
                self.state.target_lon = self.state.home_lon
                # Maintain safe RTL altitude (1500m minimum), set once by command
                if self.state.target_alt < 1500:
                    self.state.target_alt = max(self.state.alt, 1500)
                # Auto-land when within 500m of home (drone descends via landing state)
                if self.state.distance_to_home < 500:
                    print(f"[RTL] Reached home (dist={self.state.distance_to_home:.0f}m, alt={self.state.alt:.0f}m). Auto-landing...")
                    self.state.flight_state = "landing"
                    self.state.flight_mode = "LAND"
                    self.state.target_alt = 0
            
            # Battery drain based on FLIGHT TIME
            if self.state.flight_time > 0:
                max_flight_time = 7200
                self.state.battery_percent = max(0, 100 - (self.state.flight_time / max_flight_time) * 100)
            
            # Voltage drops with battery (linear)
            self.state.battery_voltage = 18.0 + (self.state.battery_percent / 100) * 4.2 + random.uniform(-0.1, 0.1)
            
            # Current draw
            self.state.battery_current = 15.0 + (100 - self.state.battery_percent) * 0.1
            
            # Temperature increases with current draw, stabilizes with cooling
            target_temp = 25 + (self.state.battery_current / 15.0) * 20
            self.state.battery_temp += (target_temp - self.state.battery_temp) * 0.02 * dt
            self.state.battery_temp = min(60, max(20, self.state.battery_temp))
            
            # Motor temp - each motor independent with thermal model
            for i in range(4):
                load_factor = self.state.motor_throttle[i] / 100.0
                target = 30 + load_factor * 45
                if i in [0, 2]:
                    target += 3
                target += self.state.motor_temp_offset[i]
                rate = 0.03 if self.state.flight_state == "flying" else 0.01
                self.state.motor_temp[i] += (target - self.state.motor_temp[i]) * rate * dt
                self.state.motor_temp[i] = min(80, max(25, self.state.motor_temp[i]))
                self.state.motor_temp_offset[i] += random.uniform(-0.05, 0.05)
                self.state.motor_temp_offset[i] = max(-3, min(3, self.state.motor_temp_offset[i]))
            
            # Internal temp - thermal equilibrium model
            avg_throttle = sum(self.state.motor_throttle) / 4
            load_factor = avg_throttle / 100.0
            target_internal = 30 + load_factor * 15 + (self.state.battery_current / 30.0) * 10
            target_internal += (self.state.external_temp - 20) * 0.3
            self.state.internal_temp += (target_internal - self.state.internal_temp) * 0.05 * dt
            self.state.internal_temp = min(55, max(25, self.state.internal_temp + random.uniform(-0.2, 0.2)))
            
            # Battery used_mah
            if self.state.battery_current > 0:
                self.state.battery_used_mah += (self.state.battery_current / 3600.0) * dt * 1000
                self.state.battery_used_mah = min(self.state.battery_capacity_mah, self.state.battery_used_mah)
            
            # Update velocity components
            heading_rad = math.radians(self.state.heading)
            self.state.vx = self.state.speed * math.cos(heading_rad)
            self.state.vy = self.state.speed * math.sin(heading_rad)
            if dt > 0:
                alt_change = self.state.alt - self.state.prev_alt
                self.state.vz = alt_change / dt if abs(alt_change) > 0.01 else self.state.vz * 0.9
            self.state.prev_alt = self.state.alt
            
            # Update previous roll/pitch/heading for rate calculations
            self.state.prev_roll = self.state.roll
            self.state.prev_pitch = self.state.pitch
            self.state.prev_heading = self.state.heading
            
        elif self.state.flight_state == "hovering":
            # Hovering in place - maintain altitude, minimal speed
            self.state.flight_time = time.time() - self.state.start_time
            self.state.speed = 1.0 + random.uniform(-0.5, 0.5)
            # Maintain altitude with small oscillation
            self.state.alt += random.uniform(-0.2, 0.2)
            self.state.alt = max(5, self.state.alt)
            # Battery still drains while hovering
            if self.state.flight_time > 0:
                max_flight_time = 7200
                self.state.battery_percent = max(0, 100 - (self.state.flight_time / max_flight_time) * 100)
            self.state.battery_voltage = 18.0 + (self.state.battery_percent / 100) * 4.2 + random.uniform(-0.1, 0.1)
            self.state.battery_current = 12.0 + random.uniform(-1, 1)  # less current than forward flight
            # Update velocity (near zero in hover)
            self.state.vx = random.uniform(-0.5, 0.5)
            self.state.vy = random.uniform(-0.5, 0.5)
            self.state.vz = random.uniform(-0.2, 0.2)
            self.state.prev_alt = self.state.alt
            self.state.prev_roll = self.state.roll
            self.state.prev_pitch = self.state.pitch
            self.state.prev_heading = self.state.heading
            # Update sensors and navigation even while hovering
            self.update_navigation(dt)
            
        elif self.state.flight_state == "landing":
            # Realistic landing: decelerate, descend gradually, then touch down
            self.state.flight_time = time.time() - self.state.start_time
            # Decelerate horizontally
            self.state.speed = max(0, self.state.speed * 0.92)  # exponential decel
            # Descent rate depends on altitude: faster high up, slower near ground
            if self.state.alt > 1000:
                descent_rate = 20.0  # m/s cruise descent
            elif self.state.alt > 100:
                descent_rate = 10.0  # m/s approach descent
            elif self.state.alt > 20:
                descent_rate = 3.0   # m/s final approach
            elif self.state.alt > 5:
                descent_rate = 1.5   # m/s short final
            else:
                descent_rate = 0.5   # m/s touchdown
            self.state.alt -= descent_rate * dt
            self.state.alt = max(0, self.state.alt)
            # Update velocity for vz display
            self.state.vz = -descent_rate
            self.state.vx *= 0.92
            self.state.vy *= 0.92
            # Keep updating navigation for distance display
            self.update_navigation(dt)
            # Battery continues draining (lower rate during landing)
            self.state.battery_current = 8.0 + random.uniform(-1, 1)
            # Touchdown
            if self.state.alt <= 0:
                self.state.alt = 0
                self.state.speed = 0
                self.state.vx = 0
                self.state.vy = 0
                self.state.vz = 0
                self.state.flight_state = "ground"
                self.state.arm_state = False
                self.state.user_disarmed = True  # prevent auto-restart after landing
                self.state.flight_mode = "STABILIZE"
                self.state.failsafe_active = False
                self.state.failsafe_reason = ""
                self.state.direct_to = False
                self.state.mission_target_name = ""
                if self.state.current_mission:
                    m = self.state.current_mission
                    now = time.time()
                    m["end_time"] = now
                    m["duration_s"] = round(now - m["start_time"])
                    m["fuel_used"] = round(m["start_fuel"] - self.state.fuel_quantity, 1)
                    m["distance_km"] = round((self.state.distance_traveled - m["start_distance"]) / 1000, 1)
                    m["status"] = "ABORTED" if m["aborted"] else "COMPLETED"
                    del m["start_fuel"], m["start_distance"], m["aborted"]
                    self.state.mission_history.insert(0, m)
                    self.state.current_mission = None
                    try:
                        with open('/app/mission_history.json', 'w') as f:
                            json.dump(self.state.mission_history, f)
                        print(f"[HISTORY] Mission saved: {m['name']} — {m['status']}")
                    except Exception as e:
                        print(f"[HISTORY] Failed to save: {e}")
                print(f"[LANDING] Touchdown! Disarmed. Total flight time: {self.state.flight_time:.0f}s")
                
    def check_failsafe(self):
        """Check failsafe conditions"""
        
        # Battery low
        if self.state.battery_percent < 20 and not self.state.failsafe_active:
            self.state.failsafe_active = True
            self.state.failsafe_reason = "Battery low"
            self.state.flight_mode = "RTL"
            
        # Critical battery
        if self.state.battery_percent < 10:
            self.state.failsafe_reason = "Critical battery - landing"
            self.state.flight_mode = "LAND"
            self.state.flight_state = "landing"
            
        # Geofence breach
        dlat = self.state.lat - GEOFENCE_CENTER_LAT
        dlon = self.state.lon - GEOFENCE_CENTER_LON
        mid_lat_gf = (self.state.lat + GEOFENCE_CENTER_LAT) / 2
        distance = math.sqrt(
            (dlat * 111320) ** 2 + 
            (dlon * 111320 * math.cos(math.radians(mid_lat_gf))) ** 2
        )
        
        if distance > GEOFENCE_RADIUS_M:
            self.state.geofence_breached = True
            if not self.state.failsafe_active:
                self.state.failsafe_active = True
                self.state.failsafe_reason = "Geofence breach"
                self.state.flight_mode = "RTL"
        else:
            self.state.geofence_breached = False
            
        # Low signal
        if self.state.signal_strength < -90:
            if not self.state.failsafe_active:
                self.state.failsafe_active = True
                self.state.failsafe_reason = "Low signal"
                
        # Clear failsafe if conditions improve
        if self.state.failsafe_active:
            if (self.state.battery_percent > 25 and 
                not self.state.geofence_breached and 
                self.state.signal_strength > -85):
                self.state.failsafe_active = False
                self.state.failsafe_reason = ""
                
    def update_sensors(self, dt: float):
        """Simulate sensor readings with noise"""
        
        # GPS - more realistic satellite/HDOP variation
        # Use slow sine wave + random for satellites
        sat_base = 12 + math.sin(time.time() * 0.05) * 2  # base 10-14
        sat_noise = random.randint(-2, 2)
        self.state.gps_satellites = max(6, min(14, int(sat_base + sat_noise)))
        # Occasionally drop to 8-9 (simulating obstruction)
        if random.random() < 0.02:  # 2% chance per update
            self.state.gps_satellites = max(6, self.state.gps_satellites - random.randint(2, 4))
        # HDOP inversely correlates with satellite count
        hdop_target = 0.6 + (14 - self.state.gps_satellites) * 0.15
        self.state.gps_hdop += (hdop_target - self.state.gps_hdop) * 0.1 * dt
        # Add occasional HDOP spikes
        if random.random() < 0.01:
            self.state.gps_hdop += random.uniform(0.3, 0.8)
        self.state.gps_hdop = max(0.5, min(3.0, self.state.gps_hdop + random.uniform(-0.05, 0.05)))
        self.state.gps_ground_speed = self.state.speed + random.uniform(-0.5, 0.5)
        
        # Barometer - smoother changes with slow drift
        # Base pressure at sea level: 1013.25 hPa
        # Drops ~12 hPa per 100m (standard atmosphere)
        base_pressure = 1013.25 - (self.state.alt / 100) * 12
        # Slow weather drift (over minutes, not seconds)
        self.state.weather_drift += random.uniform(-0.01, 0.01) * dt
        self.state.weather_drift = max(-3, min(3, self.state.weather_drift))
        weather_variation = math.sin(time.time() * 0.1) * 2 + self.state.weather_drift
        # Reduced sensor noise
        sensor_noise = random.uniform(-0.3, 0.3)
        # Altitude-dependent noise
        alt_noise = random.uniform(-0.1, 0.1) * (self.state.alt / 100)
        # Smooth convergence to target
        target_pressure = base_pressure + weather_variation + sensor_noise + alt_noise
        self.state.pressure += (target_pressure - self.state.pressure) * 0.2 * dt
        self.state.pressure = max(900, min(1050, self.state.pressure))
        self.state.baro_alt = self.state.alt + random.uniform(-0.3, 0.3)
        
        # External temperature - smooth transitions with lapse rate
        # Target based on altitude (lapse rate: -6.5°C per 1000m)
        target_ext_temp = 20 - (self.state.alt / 1000) * 6.5
        # Add slow weather drift (period ~300s)
        target_ext_temp += math.sin(time.time() * (2 * math.pi / 300)) * 2
        # Smooth convergence to target
        self.state.external_temp += (target_ext_temp - self.state.external_temp) * 0.1 * dt
        self.state.external_temp = max(-30, min(45, self.state.external_temp + random.uniform(-0.2, 0.2)))
        
        # IMU - flight dynamics
        if self.state.flight_state in ["flying", "hovering", "landing"]:
            # Calculate roll/pitch/yaw rates
            roll_rate = (self.state.roll - self.state.prev_roll) / dt if dt > 0 else 0
            pitch_rate = (self.state.pitch - self.state.prev_pitch) / dt if dt > 0 else 0
            yaw_rate = (self.state.heading - self.state.prev_heading) / dt if dt > 0 else 0
            # Handle yaw wraparound
            if yaw_rate > 180:
                yaw_rate -= 360
            elif yaw_rate < -180:
                yaw_rate += 360
            
            # Accelerometer: reflect actual flight dynamics
            # accel_x: roll causes centripetal acceleration
            accel_x_base = roll_rate * 0.05  # centripetal from turning
            # accel_y: pitch changes
            accel_y_base = pitch_rate * 0.05
            # accel_z: gravity + vertical acceleration
            vertical_accel = (self.state.vz - 0) * 0.1  # deviation from cruise
            accel_z_base = -9.81 + vertical_accel
            
            # Turbulence varies with speed
            self.state.turbulence_intensity = (self.state.speed / 90.0) * random.uniform(0.3, 0.5)
            turbulence = random.gauss(0, self.state.turbulence_intensity)
            # Occasional bumps (turbulence)
            if random.random() < 0.05:
                turbulence += random.uniform(-2, 2)
            
            self.state.accel_x = accel_x_base + random.gauss(0, self.state.turbulence_intensity)
            self.state.accel_y = accel_y_base + random.gauss(0, self.state.turbulence_intensity)
            self.state.accel_z = accel_z_base + random.gauss(0, self.state.turbulence_intensity * 0.5)
        else:
            # Ground - minimal noise
            self.state.accel_x = random.gauss(0, 0.01)
            self.state.accel_y = random.gauss(0, 0.01)
            self.state.accel_z = -9.81 + random.gauss(0, 0.01)
        
        # Gyroscope - reflect actual rotation rates
        if self.state.flight_state in ["flying", "hovering", "landing"]:
            roll_rate = (self.state.roll - self.state.prev_roll) / dt if dt > 0 else 0
            pitch_rate = (self.state.pitch - self.state.prev_pitch) / dt if dt > 0 else 0
            yaw_rate = (self.state.heading - self.state.prev_heading) / dt if dt > 0 else 0
            # Handle yaw wraparound
            if yaw_rate > 180:
                yaw_rate -= 360
            elif yaw_rate < -180:
                yaw_rate += 360
            # Gyro noise proportional to speed
            gyro_noise_scale = 0.5 + (self.state.speed / 90.0) * 1.0
            self.state.gyro_x = roll_rate + random.gauss(0, gyro_noise_scale)
            self.state.gyro_y = pitch_rate + random.gauss(0, gyro_noise_scale)
            self.state.gyro_z = yaw_rate + random.gauss(0, gyro_noise_scale)
        else:
            self.state.gyro_x = random.gauss(0, 0.01)
            self.state.gyro_y = random.gauss(0, 0.01)
            self.state.gyro_z = random.gauss(0, 0.01)
        
        # Magnetometer
        self.state.mag_x = math.cos(math.radians(self.state.heading)) * 25 + random.gauss(0, 0.5)
        self.state.mag_y = math.sin(math.radians(self.state.heading)) * 25 + random.gauss(0, 0.5)
        self.state.mag_z = -45 + random.gauss(0, 0.5)
        
        # Signal - degrade with distance from home
        # Base signal at home: -40 dBm, loses ~0.08 dBm per km
        distance_km = self.state.distance_to_home / 1000.0
        base_signal = -40 - distance_km * 0.08
        # Add noise ±3 dBm
        signal_noise = random.uniform(-3, 3)
        self.state.signal_strength = base_signal + signal_noise
        self.state.signal_strength = max(-100, min(-30, self.state.signal_strength))
        self.state.link_quality = max(0, min(100, 100 + self.state.signal_strength + 30))

        # ── Engine (TPE331-10GD) ──────────────────────────────────────────
        fs = self.state.flight_state
        armed = self.state.arm_state
        # tgt_flow in L/h (JP-8, capacità totale 22,950 L, autonomia ~34h cruise)
        if not armed:
            tgt_egt = 0.0; tgt_rpm = 0.0; tgt_torq = 0.0; tgt_flow = 0.0
        elif fs == "ground":
            tgt_egt = 350.0; tgt_rpm = 62.0; tgt_torq = 12.0; tgt_flow = 340.0
        elif fs == "taking_off":
            tgt_egt = 755.0; tgt_rpm = 96.0; tgt_torq = 88.0; tgt_flow = 1020.0
        elif fs == "flying":
            spd_factor = self.state.speed / 65.0
            tgt_egt = 610.0 + spd_factor * 40.0; tgt_rpm = 84.0 + spd_factor * 5.0
            tgt_torq = 52.0 + spd_factor * 12.0; tgt_flow = 675.0 + spd_factor * 91.0
        elif fs == "hovering":
            tgt_egt = 580.0; tgt_rpm = 80.0; tgt_torq = 44.0; tgt_flow = 580.0
        else:  # landing
            tgt_egt = 450.0; tgt_rpm = 71.0; tgt_torq = 22.0; tgt_flow = 420.0
        alpha = min(1.0, dt * 0.4)
        self.state.engine_egt = self.state.engine_egt + (tgt_egt - self.state.engine_egt) * alpha + random.gauss(0, 1.5)
        self.state.engine_rpm_pct = self.state.engine_rpm_pct + (tgt_rpm - self.state.engine_rpm_pct) * alpha + random.gauss(0, 0.2)
        self.state.engine_torque_pct = self.state.engine_torque_pct + (tgt_torq - self.state.engine_torque_pct) * alpha + random.gauss(0, 0.3)
        self.state.engine_egt = max(0, min(815, self.state.engine_egt))
        self.state.engine_rpm_pct = max(0, min(100, self.state.engine_rpm_pct))
        self.state.engine_torque_pct = max(0, min(100, self.state.engine_torque_pct))
        # Oil temp warms up with EGT
        oil_tgt = 30 + self.state.engine_egt * 0.07
        self.state.engine_oil_temp += (oil_tgt - self.state.engine_oil_temp) * 0.05 * dt + random.gauss(0, 0.1)
        self.state.engine_oil_temp = max(20, min(110, self.state.engine_oil_temp))
        oil_p_tgt = 55.0 if armed else 0.0
        self.state.engine_oil_pressure += (oil_p_tgt - self.state.engine_oil_pressure) * 0.2 * dt + random.gauss(0, 0.2)
        self.state.engine_oil_pressure = max(0, min(80, self.state.engine_oil_pressure))

        # ── Fuel system (L/h) ─────────────────────────────────────────────
        self.state.fuel_flow = tgt_flow + random.gauss(0, 5.0)
        self.state.fuel_flow = max(0, self.state.fuel_flow)
        consumed_this_step = self.state.fuel_flow * (dt / 3600.0)  # kg this tick
        self.state.fuel_quantity = max(0, self.state.fuel_quantity - consumed_this_step)
        self.state.fuel_consumed += consumed_this_step

        # ── Air Data System ───────────────────────────────────────────────
        self.state.ias = self.state.speed + random.gauss(0, 0.3)
        # TAS increases with altitude: TAS = IAS / sqrt(rho/rho0), rho/rho0 ~ e^(-alt/8435)
        density_ratio = math.exp(-self.state.alt / 8435.0)
        self.state.tas = self.state.ias / math.sqrt(density_ratio) if density_ratio > 0 else self.state.ias
        # Mach: speed of sound at altitude T = 288.15 - 0.0065*alt (tropopause below 11km)
        T_abs = max(216.65, 288.15 - 0.0065 * self.state.alt)
        a = 340.29 * math.sqrt(T_abs / 288.15)
        self.state.mach = self.state.tas / a
        # Density altitude
        self.state.density_alt = self.state.alt / density_ratio if density_ratio > 0 else self.state.alt
        # Vertical speed (smoothed vz)
        self.state.vertical_speed = self.state.vz + random.gauss(0, 0.05)

        # ── Electrical system ─────────────────────────────────────────────
        load_factor = 0.3 + (self.state.engine_rpm_pct / 100.0) * 0.6
        self.state.generator_load = load_factor * 100.0 + random.gauss(0, 1.0)
        self.state.generator_load = max(0, min(100, self.state.generator_load))
        self.state.avionics_current = 12.0 + load_factor * 10.0 + random.gauss(0, 0.3)
        self.state.bus_voltage = 28.5 - load_factor * 0.8 + random.gauss(0, 0.05)
        self.state.bus_voltage = max(24.0, min(30.0, self.state.bus_voltage))
        self.state.total_power = self.state.bus_voltage * self.state.avionics_current

        # ── Datalink ──────────────────────────────────────────────────────
        dist_km = distance_km  # reuse from signal section
        self.state.link_mode = "LOS" if dist_km < 200 else "SATCOM"
        base_latency = 80.0 if self.state.link_mode == "LOS" else 550.0
        self.state.link_latency = base_latency + dist_km * 0.15 + random.gauss(0, 5.0)
        self.state.link_latency = max(50, min(900, self.state.link_latency))
        sig_factor = (self.state.link_quality / 100.0)
        self.state.downlink_kbps = (45.0 * sig_factor + random.gauss(0, 1.0))
        self.state.downlink_kbps = max(0.1, min(120.0, self.state.downlink_kbps))
        self.state.uplink_kbps = (8.0 * sig_factor + random.gauss(0, 0.2))
        self.state.uplink_kbps = max(0.1, min(20.0, self.state.uplink_kbps))
        pkt_loss_base = max(0, (1.0 - sig_factor) * 8.0)
        self.state.packet_loss_pct = pkt_loss_base + random.uniform(0, 0.2)
        self.state.packet_loss_pct = max(0, min(25.0, self.state.packet_loss_pct))

        # ── Environmental ─────────────────────────────────────────────────
        self.state._wind_drift += random.gauss(0, 0.02) * dt
        self.state._wind_drift = max(-5, min(5, self.state._wind_drift))
        wind_tgt = 5.0 + math.sin(time.time() * 0.003) * 4.0 + self.state._wind_drift
        self.state.wind_speed += (wind_tgt - self.state.wind_speed) * 0.05 * dt + random.gauss(0, 0.05)
        self.state.wind_speed = max(0, min(35, self.state.wind_speed))
        self.state.wind_direction += math.sin(time.time() * 0.001) * 0.5 * dt + random.gauss(0, 0.1)
        self.state.wind_direction = self.state.wind_direction % 360
        self.state.wind_gusts = self.state.wind_speed + random.uniform(0, 4.0)
        self.state._humidity_drift += random.gauss(0, 0.01) * dt
        self.state._humidity_drift = max(-10, min(10, self.state._humidity_drift))
        hum_tgt = 60.0 + math.sin(time.time() * 0.002) * 15.0 + self.state._humidity_drift
        self.state.humidity += (hum_tgt - self.state.humidity) * 0.02 * dt
        self.state.humidity = max(10, min(100, self.state.humidity))
        # QNH follows sea-level pressure
        self.state.qnh = 1013.25 + self.state.weather_drift * 2.0 + random.gauss(0, 0.05)
        # Icing: risk when external_temp in [-10, 2]°C and humidity > 70%
        ext_t = self.state.external_temp
        if -10 <= ext_t <= 2 and self.state.humidity > 70:
            self.state.icing_risk = "HIGH" if self.state.humidity > 85 else "MEDIUM"
        elif -14 <= ext_t <= 4 and self.state.humidity > 60:
            self.state.icing_risk = "MEDIUM"
        else:
            self.state.icing_risk = "LOW"

    def update_motors(self, dt: float):
        """Update motor RPM based on throttle and flight state"""
        
        if not self.state.arm_state:
            self.state.motor_rpm = [0, 0, 0, 0]
            self.state.motor_throttle = [0, 0, 0, 0]
            return
            
        if self.state.flight_state == "ground":
            # Each motor has slight independent idle variation
            idle = [2000 + random.randint(-100, 100) for _ in range(4)]
            self.state.motor_rpm = idle
            self.state.motor_throttle = [10 + random.randint(-2, 2) for _ in range(4)]
        elif self.state.flight_state == "taking_off":
            # Independent motor values during takeoff
            self.state.motor_rpm = [8000 + random.randint(-500, 500) for _ in range(4)]
            self.state.motor_throttle = [60 + random.randint(-5, 5) for _ in range(4)]
        elif self.state.flight_state == "flying":
            # Calculate roll difference for differential thrust (turning)
            target_heading = self.state.ground_course
            diff = (target_heading - self.state.heading + 180) % 360 - 180
            
            # Base throttle from battery percentage
            base_throttle = 50 + self.state.battery_percent * 0.3
            
            # Each motor has independent throttle with ±3-5% variation
            # During turns, opposite motors have different throttle
            # Positive roll = turning right, right motors (1,3) spin faster
            throttle = []
            for i in range(4):
                motor_throttle = base_throttle + random.uniform(-3, 3)
                # Apply differential thrust based on turn direction
                if abs(diff) > 1:  # actively turning
                    if i in [1, 3]:  # right motors (outside of turn when turning right)
                        motor_throttle += abs(diff) * 0.5
                    else:  # left motors (inside of turn)
                        motor_throttle -= abs(diff) * 0.3
                throttle.append(min(85, max(25, motor_throttle)))
            self.state.motor_throttle = throttle
            
            # Each motor has independent RPM with ±3-5% variation
            # RPM range 6000-14000 during cruise
            rpm = []
            for i in range(4):
                # Base RPM from throttle
                base_rpm = 8000 + self.state.motor_throttle[i] * 100
                # Add per-motor offset (±3-5%)
                offset = base_rpm * self.state.motor_rpm_offset[i]
                # Slow drift of offset over time
                self.state.motor_rpm_offset[i] += random.uniform(-0.001, 0.001)
                self.state.motor_rpm_offset[i] = max(-0.05, min(0.05, self.state.motor_rpm_offset[i]))
                motor_rpm = base_rpm + offset + random.randint(-200, 200)
                rpm.append(min(15000, max(6000, motor_rpm)))
            self.state.motor_rpm = rpm
        elif self.state.flight_state == "landing":
            # Descending - throttle decreases with altitude
            landing_throttle = max(10, 15 + (self.state.alt / 100) * 10)
            self.state.motor_throttle = [landing_throttle + random.randint(-3, 3) for _ in range(4)]
            landing_rpm = max(2000, 3000 + int(self.state.alt * 30))
            self.state.motor_rpm = [landing_rpm + random.randint(-200, 200) for _ in range(4)]
        elif self.state.flight_state == "hovering":
            # Hovering: stable throttle, moderate RPM
            hover_throttle = 45 + random.uniform(-3, 3)
            self.state.motor_throttle = [hover_throttle + random.uniform(-2, 2) for _ in range(4)]
            hover_rpm = 7000 + random.randint(-300, 300)
            self.state.motor_rpm = [hover_rpm + random.randint(-200, 200) for _ in range(4)]
            
    def simulate(self, dt: float):
        """Main simulation update"""
        
        self.state.timestamp = time.time()

        # Debug: print state if flying
        if self.state.flight_state == "flying":
            print(f"[FLYING] lat={self.state.lat:.5f}, lon={self.state.lon:.5f}, alt={self.state.alt:.1f}, target_alt={self.state.target_alt}")
        
        # Update components
        self.update_flight(dt)
        self.update_motors(dt)
        self.check_failsafe()
        self.update_sensors(dt)
        
        # Update heading based on navigation
        if self.state.flight_state == "flying":
            target_heading = self.state.ground_course
            diff = (target_heading - self.state.heading + 180) % 360 - 180
            self.state.heading += diff * 0.15  # convergence rate for turning
            # Add realistic wind drift / course corrections oscillation
            wind_drift = math.sin(time.time() * 0.7) * 2.5 + math.sin(time.time() * 1.3) * 1.5
            self.state.heading += wind_drift * 0.1 + random.gauss(0, 0.3)
            self.state.heading = self.state.heading % 360
            
            # Add some roll/pitch based on turning
            self.state.roll = diff * 0.5 + wind_drift * 0.3 + random.gauss(0, 1)
            self.state.pitch = (self.state.target_alt - self.state.alt) * 0.1 + random.gauss(0, 0.5)
            self.state.yaw = self.state.heading
            
            self.state.roll = max(-30, min(30, self.state.roll))
            self.state.pitch = max(-20, min(20, self.state.pitch))

        # Hovering: gentle oscillation around current heading
        if self.state.flight_state == "hovering":
            wind_drift = math.sin(time.time() * 0.5) * 1.5
            self.state.heading += wind_drift * 0.05 + random.gauss(0, 0.2)
            self.state.heading = self.state.heading % 360
            self.state.roll = wind_drift * 0.2 + random.gauss(0, 0.5)
            self.state.pitch = random.gauss(0, 0.3)
            self.state.yaw = self.state.heading
            self.state.roll = max(-5, min(5, self.state.roll))
            self.state.pitch = max(-5, min(5, self.state.pitch))
        
        # Landing: level out gradually
        if self.state.flight_state == "landing":
            self.state.roll *= 0.85  # dampen roll
            self.state.pitch = max(-3, min(3, self.state.pitch * 0.85 + random.gauss(0, 0.2)))
            self.state.yaw = self.state.heading
        
        # Clear attitude on ground
        if self.state.flight_state == "ground":
            self.state.roll *= 0.9
            self.state.pitch *= 0.9
            
    async def handle_command(self, command: dict):
        """Handle incoming commands with realistic state transitions"""
        cmd = command.get("action", "")
        print(f"[CMD] Received: {cmd}, current state: {self.state.flight_state}, mode: {self.state.flight_mode}, armed: {self.state.arm_state}")
        
        if cmd == "arm":
            # Can only arm on ground
            if self.state.flight_state == "ground":
                self.state.arm_state = True
                self.state.user_disarmed = False
                self.state.failsafe_active = False
                self.state.failsafe_reason = ""
                print(f"[CMD] Armed. Ready for takeoff.")
            else:
                print(f"[CMD] Cannot arm: not on ground (state={self.state.flight_state})")
                
        elif cmd == "disarm":
            if self.state.flight_state == "ground" or self.state.flight_state == "hovering":
                # Safe disarm on ground or hovering low
                self.state.arm_state = False
                self.state.user_disarmed = True
                self.state.flight_state = "ground"
                self.state.speed = 0
                self.state.flight_mode = "STABILIZE"
                print(f"[CMD] Disarmed safely on ground.")
            elif self.state.flight_state in ["flying", "taking_off"]:
                # Emergency disarm mid-flight! Cut motors, fall.
                self.state.arm_state = False
                self.state.user_disarmed = True
                self.state.flight_state = "landing"  # emergency descent
                self.state.flight_mode = "LAND"
                self.state.failsafe_active = True
                self.state.failsafe_reason = "EMERGENCY DISARM - motors cut!"
                print(f"[CMD] ⚠ EMERGENCY DISARM mid-flight!")
            
        elif cmd == "takeoff":
            if self.state.arm_state and self.state.flight_state == "ground":
                self.state.flight_state = "taking_off"
                self.state.start_time = time.time()
                self.state.target_alt = 50  # default takeoff altitude
                if self.state.flight_mode == "STABILIZE":
                    self.state.flight_mode = "ALT_HOLD"
                print(f"[CMD] Taking off... target alt={self.state.target_alt}m")
            elif not self.state.arm_state:
                print(f"[CMD] Cannot takeoff: not armed")
            else:
                print(f"[CMD] Cannot takeoff: already airborne (state={self.state.flight_state})")
                
        elif cmd == "land":
            if self.state.flight_state in ["flying", "hovering", "taking_off"]:
                self.state.flight_state = "landing"
                self.state.flight_mode = "LAND"
                self.state.target_alt = 0
                print(f"[CMD] Landing initiated from alt={self.state.alt:.1f}m")
            else:
                print(f"[CMD] Cannot land: state={self.state.flight_state}")
                
        elif cmd == "rtl":
            if self.state.flight_state in ["flying", "hovering", "taking_off", "landing"]:
                # If landing, abort and return to flying state
                if self.state.flight_state == "landing":
                    self.state.flight_state = "flying"
                    print(f"[CMD] RTL: aborting landing, returning to flying state")
                self.state.flight_mode = "RTL"
                self.state.direct_to = False
                self.state.mission_target_name = ""
                if self.state.current_mission:
                    self.state.current_mission["aborted"] = True
                self.state.target_lat = self.state.home_lat
                self.state.target_lon = self.state.home_lon
                # Climb to safe RTL altitude (at least 1500m)
                rtl_alt = max(self.state.alt, 1500)
                self.state.target_alt = rtl_alt
                print(f"[CMD] RTL: climbing to {rtl_alt:.0f}m then heading home (dist={self.state.distance_to_home:.0f}m)")
            else:
                print(f"[CMD] Cannot RTL: state={self.state.flight_state}")
                
        elif cmd == "auto":
            if self.state.flight_state in ["flying", "hovering"]:
                self.state.flight_mode = "AUTO"
                # Find nearest waypoint ahead (don't restart from WP1)
                best_wp = 1
                best_dist = float('inf')
                for i in range(1, len(WAYPOINTS)):
                    wp = WAYPOINTS[i]
                    dlat = wp["lat"] - self.state.lat
                    dlon = wp["lon"] - self.state.lon
                    dist = math.sqrt(dlat**2 + dlon**2) * 111320
                    if dist < best_dist:
                        best_dist = dist
                        best_wp = i
                # Start from nearest waypoint
                self.state.current_waypoint = best_wp
                self.state.target_lat = WAYPOINTS[best_wp]["lat"]
                self.state.target_lon = WAYPOINTS[best_wp]["lon"]
                self.state.target_alt = WAYPOINTS[best_wp]["alt"]
                print(f"[CMD] AUTO mode: navigating to WP{best_wp} ({WAYPOINTS[best_wp]['name']}, dist={best_dist:.0f}m)")
            elif self.state.flight_state == "ground" and self.state.arm_state:
                # Auto from ground = arm + takeoff + auto mission
                self.state.flight_state = "taking_off"
                self.state.start_time = time.time()
                self.state.flight_mode = "AUTO"
                self.state.current_waypoint = 1
                self.state.target_lat = WAYPOINTS[1]["lat"]
                self.state.target_lon = WAYPOINTS[1]["lon"]
                self.state.target_alt = WAYPOINTS[1]["alt"]
                print(f"[CMD] AUTO mode from ground: starting mission")
            else:
                print(f"[CMD] Cannot switch to AUTO: state={self.state.flight_state}, armed={self.state.arm_state}")
                
        elif cmd == "stabilize":
            if self.state.flight_state == "flying":
                self.state.flight_mode = "STABILIZE"
                # Hover in place
                self.state.flight_state = "hovering"
                print(f"[CMD] STABILIZE: hovering at current position")
                
        elif cmd == "althold":
            if self.state.flight_state in ["flying", "hovering"]:
                self.state.flight_mode = "ALT_HOLD"
                self.state.flight_state = "hovering"
                print(f"[CMD] ALT_HOLD: maintaining altitude {self.state.alt:.0f}m")
                
        elif cmd == "set_target":
            lat  = command.get("lat")
            lon  = command.get("lon")
            name = command.get("name", "Target")
            if lat is not None and lon is not None:
                self.state.target_lat = float(lat)
                self.state.target_lon = float(lon)
                self.state.target_alt = 12200  # quota di crociera operativa
                self.state.direct_to = True
                self.state.mission_target_name = name
                self.state.current_mission = {
                    "name": name,
                    "target_lat": float(lat),
                    "target_lon": float(lon),
                    "start_time": time.time(),
                    "start_fuel": self.state.fuel_quantity,
                    "start_distance": self.state.distance_traveled,
                    "aborted": False,
                }
                if self.state.flight_state == "ground":
                    self.state.arm_state = True
                    self.state.user_disarmed = False
                    self.state.failsafe_active = False
                    self.state.failsafe_reason = ""
                    self.state.flight_state = "taking_off"
                    self.state.start_time = time.time()
                    self.state.flight_mode = "AUTO"
                    print(f"[SET_TARGET] Decollo verso '{name}' ({lat:.4f}°N, {lon:.4f}°E)")
                elif self.state.flight_state in ["flying", "hovering"]:
                    self.state.flight_mode = "AUTO"
                    self.state.flight_state = "flying"
                    print(f"[SET_TARGET] Rotta diretta verso '{name}' ({lat:.4f}°N, {lon:.4f}°E)")

        elif cmd == "set_home":
            old_home = f"({self.state.home_lat:.5f}, {self.state.home_lon:.5f})"
            self.state.home_lat = self.state.lat
            self.state.home_lon = self.state.lon
            self.state.home_alt = self.state.alt
            print(f"[CMD] Home set: ({self.state.lat:.5f}, {self.state.lon:.5f}, {self.state.alt:.0f}m) [was {old_home}]")
            
        elif cmd == "goto_waypoint":
            wp_idx = command.get("waypoint", 0)
            if 0 <= wp_idx < len(WAYPOINTS):
                self.state.current_waypoint = wp_idx
                self.state.target_lat = WAYPOINTS[wp_idx]["lat"]
                self.state.target_lon = WAYPOINTS[wp_idx]["lon"]
                self.state.target_alt = WAYPOINTS[wp_idx]["alt"]
                self.state.flight_mode = "AUTO"
                print(f"[CMD] Goto WP{wp_idx}: {WAYPOINTS[wp_idx]['name']}")
                
        elif cmd == "reset":
            self.reset_state()
            print(f"[CMD] Full reset")
    
    def reset_state(self):
        """Reset drone state to initial values"""
        self.state.lat = WAYPOINTS[0]["lat"]
        self.state.lon = WAYPOINTS[0]["lon"]
        self.state.alt = 0.0
        self.state.home_lat = WAYPOINTS[0]["lat"]
        self.state.home_lon = WAYPOINTS[0]["lon"]
        self.state.home_alt = 0.0
        self.state.vx = 0.0
        self.state.vy = 0.0
        self.state.vz = 0.0
        self.state.speed = 0.0
        self.state.heading = 0.0
        self.state.ground_course = 0.0
        self.state.roll = 0.0
        self.state.pitch = 0.0
        self.state.yaw = 0.0
        self.state.battery_percent = 100.0
        self.state.battery_voltage = 22.2
        self.state.battery_current = 0.0
        self.state.battery_used_mah = 0
        self.state.battery_temp = 25.0
        self.state.motor_rpm = [0, 0, 0, 0]
        self.state.motor_throttle = [0, 0, 0, 0]
        self.state.motor_temp = [25, 25, 25, 25]
        self.state.flight_mode = "STABILIZE"
        self.state.arm_state = False
        self.state.flight_state = "ground"
        self.state.current_waypoint = 0
        self.state.target_lat = WAYPOINTS[1]["lat"]
        self.state.target_lon = WAYPOINTS[1]["lon"]
        self.state.target_alt = WAYPOINTS[1]["alt"]
        self.state.failsafe_active = False
        self.state.failsafe_reason = ""
        self.state.geofence_breached = False
        self.state.distance_traveled = 0.0
        self.state.direct_to = False
        self.state.mission_target_name = ""
        self.state.user_disarmed = True
        self.state.fuel_quantity = 22950.0
        self.state.fuel_consumed = 0.0
        print("Drone state reset!")
        
    async def client_handler(self, websocket):
        """Handle client connection"""
        self.clients.append(websocket)
        print(f"Client connected. Total clients: {len(self.clients)}")
        
        try:
            async for message in websocket:
                try:
                    command = json.loads(message)
                    await self.handle_command(command)
                except json.JSONDecodeError:
                    print(f"Invalid JSON: {message}")
        except Exception as e:
            print(f"Client error: {e}")
        finally:
            self.clients.remove(websocket)
            print(f"Client disconnected. Total clients: {len(self.clients)}")
            
    async def run(self):
        """Main run loop"""
        print("Starting PLC Drone Simulator...")
        
        async with ws_serve(self.client_handler, "0.0.0.0", 8765):
            print("WebSocket server running on ws://0.0.0.0:8765")
            last_time = time.time()
            while self.running:
                current_time = time.time()
                dt = current_time - last_time
                last_time = current_time
                
                # Simulate
                self.simulate(dt)
                
                # Broadcast
                await self.broadcast()
                
                # Control rate
                await asyncio.sleep(0.5)  # 2 Hz


# ============================================================================
# MAIN
# ============================================================================

async def main():
    simulator = PLCSimulator()
    await simulator.run()

if __name__ == "__main__":
    asyncio.run(main())
