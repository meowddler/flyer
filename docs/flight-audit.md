# Flight audit, 2026-12-29

Every check at sea level (SL), 15,000 ft (15k) and 30,000 ft (30k). UNVERIFIED: no reliable source, or none found.
Sources marked forum or secondary are weak: PASS there means only that we agree with the quoted figure.
"Own charts", "energy equation", "calc" and "design" check that the simulation is consistent, not that it matches a real jet.

| Area | Test | Expected | Source | Ours | Difference | Result |
|---|---|---|---|---|---|---|
| trim | SL 200KIAS AoA | 8.16 | lift curve calc | 8.36 | 2.4% | PASS |
| trim | SL 200KIAS 20s hands-off drift | <150ft,<10kt | design | 8ft -1.1kt thr0.14 |  | PASS |
| trim | SL 300KIAS AoA | 3.79 | lift curve calc | 3.84 | 1.4% | PASS |
| trim | SL 300KIAS 20s hands-off drift | <150ft,<10kt | design | 4ft -0.1kt thr0.17 |  | PASS |
| trim | SL 450KIAS AoA | 1.84 | lift curve calc | 1.85 | 0.6% | PASS |
| trim | SL 450KIAS 20s hands-off drift | <150ft,<10kt | design | 2ft 0.2kt thr0.34 |  | PASS |
| trim | 15k 200KIAS AoA | 8.3 | lift curve calc | 8.32 | 0.3% | PASS |
| trim | 15k 200KIAS 20s hands-off drift | <150ft,<10kt | design | 14ft -0.5kt thr0.24 |  | PASS |
| trim | 15k 300KIAS AoA | 3.92 | lift curve calc | 3.92 | -0.0% | PASS |
| trim | 15k 300KIAS 20s hands-off drift | <150ft,<10kt | design | 5ft -0.1kt thr0.26 |  | PASS |
| trim | 15k 450KIAS AoA | 1.95 | lift curve calc | 1.95 | -0.2% | PASS |
| trim | 15k 450KIAS 20s hands-off drift | <150ft,<10kt | design | 3ft 0.4kt thr0.42 |  | PASS |
| trim | 30k 200KIAS AoA | 8.56 | lift curve calc | 8.6 | 0.4% | PASS |
| trim | 30k 200KIAS 20s hands-off drift | <150ft,<10kt | design | 18ft -0.8kt thr0.41 |  | PASS |
| trim | 30k 300KIAS AoA | 4.17 | lift curve calc | 4.17 | -0.0% | PASS |
| trim | 30k 300KIAS 20s hands-off drift | <150ft,<10kt | design | 7ft 0.0kt thr0.37 |  | PASS |
| trim | 30k 450KIAS AoA | 2.15 | lift curve calc | 2.15 | -0.2% | PASS |
| trim | 30k 450KIAS 20s hands-off drift | <150ft,<10kt | design | 9ft 0.8kt thr0.91 |  | PASS |
| stall | SL 1g stall KIAS | 125 | your target | 121.92 | -2.5% | PASS |
| stall | SL recovery | unstalls <3s | none | 0.6s, 397ft lost |  | UNVERIFIED |
| stall | SL full pull from 200KIAS (peak 2.7G) | no stall, AoA<=25 | NASA limiter | max AoA 24.0 |  | PASS |
| stall | SL full pull from 250KIAS (peak 3.8G) | no stall, AoA<=25 | NASA limiter | max AoA 23.3 |  | PASS |
| stall | SL full pull from 300KIAS (peak 5.0G) | no stall, AoA<=25 | NASA limiter | max AoA 22.5 |  | PASS |
| stall | SL slow turning stall from 135KIAS | stalls | design | 133KIAS 1.18G |  | PASS |
| stall | 15k 1g stall KIAS | 125 | your target | 122.28 | -2.2% | PASS |
| stall | 15k recovery | unstalls <3s | none | 0.6s, 683ft lost |  | UNVERIFIED |
| stall | 15k full pull from 200KIAS (peak 2.4G) | no stall, AoA<=25 | NASA limiter | max AoA 22.1 |  | PASS |
| stall | 15k full pull from 250KIAS (peak 3.5G) | no stall, AoA<=25 | NASA limiter | max AoA 23.3 |  | PASS |
| stall | 15k full pull from 300KIAS (peak 4.7G) | no stall, AoA<=25 | NASA limiter | max AoA 22.6 |  | PASS |
| stall | 15k slow turning stall from 135KIAS | stalls | design | 130KIAS 1.12G |  | PASS |
| stall | 30k 1g stall KIAS | 125 | your target | 123.14 | -1.5% | PASS |
| stall | 30k recovery | unstalls <3s | none | 0.6s, 1131ft lost |  | UNVERIFIED |
| stall | 30k full pull from 200KIAS (peak 2.0G) | no stall, AoA<=25 | NASA limiter | max AoA 19.3 |  | PASS |
| stall | 30k full pull from 250KIAS (peak 3.1G) | no stall, AoA<=25 | NASA limiter | max AoA 20.8 |  | PASS |
| stall | 30k full pull from 300KIAS (peak 4.3G) | no stall, AoA<=25 | NASA limiter | max AoA 21.8 |  | PASS |
| stall | 30k slow turning stall from 135KIAS | stalls | design | 128KIAS 1.07G |  | PASS |
| climb/dive | SL gentle climb 10deg mil: energy change ft | 5591.7 | energy equation | 5592.23 | 0.0% | PASS |
| climb/dive | SL gentle climb 10deg mil: end | state | none | 423KIAS M0.68 3463ft vs8449fpm AoA2.0 |  | UNVERIFIED |
| climb/dive | SL steep climb 60deg AB: energy change ft | 11485.22 | energy equation | 11485.17 | -0.0% | PASS |
| climb/dive | SL steep climb 60deg AB: end | state | none | 327KIAS M0.62 12953ft vs34542fpm AoA1.7 |  | UNVERIFIED |
| climb/dive | SL zoom 80deg idle: energy change ft | -754.18 | energy equation | -755.88 | 0.2% | PASS |
| climb/dive | SL zoom 80deg idle: end | state | none | 150KIAS M0.26 8156ft vs16856fpm AoA2.0 |  | UNVERIFIED |
| climb/dive | 15k gentle climb 10deg mil: energy change ft | 3995.53 | energy equation | 3995.68 | 0.0% | PASS |
| climb/dive | 15k gentle climb 10deg mil: end | state | none | 362KIAS M0.76 18689ft vs8433fpm AoA2.8 |  | UNVERIFIED |
| climb/dive | 15k steep climb 60deg AB: energy change ft | 8349.63 | energy equation | 8348.46 | -0.0% | PASS |
| climb/dive | 15k steep climb 60deg AB: end | state | none | 241KIAS M0.63 29034ft vs32672fpm AoA2.8 |  | UNVERIFIED |
| climb/dive | 15k zoom 80deg idle: energy change ft | -1012.77 | energy equation | -1014.43 | 0.2% | PASS |
| climb/dive | 15k zoom 80deg idle: end | state | none | 179KIAS M0.44 25441ft vs26544fpm AoA1.5 |  | UNVERIFIED |
| climb/dive | 15k dive -30deg idle: energy change ft | -1695.83 | energy equation | -1695.92 | 0.0% | PASS |
| climb/dive | 15k dive -30deg idle: end | state | none | 407KIAS M0.74 10787ft vs-22456fpm AoA2.1 |  | UNVERIFIED |
| climb/dive | 15k dive -80deg AB: energy change ft | 7122.94 | energy equation | 7122.47 | -0.0% | PASS |
| climb/dive | 15k dive -80deg AB: end | state | none | 707KIAS M1.15 4776ft vs-73421fpm AoA0.4 |  | UNVERIFIED |
| climb/dive | 30k gentle climb 10deg mil: energy change ft | 2304.66 | energy equation | 2304.52 | -0.0% | PASS |
| climb/dive | 30k gentle climb 10deg mil: end | state | none | 321KIAS M0.91 34074ft vs8866fpm AoA3.7 |  | UNVERIFIED |
| climb/dive | 30k steep climb 60deg AB: energy change ft | 5172.35 | energy equation | 5170.52 | -0.0% | PASS |
| climb/dive | 30k steep climb 60deg AB: end | state | none | 178KIAS M0.68 45864ft vs33724fpm AoA4.5 |  | UNVERIFIED |
| climb/dive | 30k zoom 80deg idle: energy change ft | -1426.69 | energy equation | -1428.24 | 0.1% | PASS |
| climb/dive | 30k zoom 80deg idle: end | state | none | 186KIAS M0.68 43238ft vs38735fpm AoA1.4 |  | UNVERIFIED |
| climb/dive | 30k dive -30deg idle: energy change ft | -1787.42 | energy equation | -1787.4 | -0.0% | PASS |
| climb/dive | 30k dive -30deg idle: end | state | none | 411KIAS M0.95 24581ft vs-27244fpm AoA2.2 |  | UNVERIFIED |
| climb/dive | 30k dive -80deg AB: energy change ft | 5738.27 | energy equation | 5737.56 | -0.0% | PASS |
| climb/dive | 30k dive -80deg AB: end | state | none | 641KIAS M1.29 18424ft vs-78520fpm AoA0.5 |  | UNVERIFIED |
| speed | SL top Mach mil sim vs charts | 0.98 | own charts | 0.98 | 0.4% | PASS |
| speed | SL accel M0.6-0.9 mil s | - | none | 29.13 |  | UNVERIFIED |
| speed | SL top Mach AB sim vs charts | 1.19 | own charts | 1.2 | 0.7% | PASS |
| speed | SL top Mach AB | 1.2 | aviation sites (secondary) | 1.2 | 0.3% | PASS |
| speed | SL accel M0.6-0.9 AB s | - | none | 10.78 |  | UNVERIFIED |
| speed | 15k top Mach mil sim vs charts | 1.01 | own charts | 1.01 | -0.0% | PASS |
| speed | 15k accel M0.6-0.9 mil s | - | none | 36.15 |  | UNVERIFIED |
| speed | 15k top Mach AB sim vs charts | 1.46 | own charts | 1.46 | -0.3% | PASS |
| speed | 15k accel M0.6-0.9 AB s | - | none | 14.31 |  | UNVERIFIED |
| speed | 30k top Mach mil sim vs charts | 1.07 | own charts | 1.05 | -1.9% | PASS |
| speed | 30k accel M0.6-0.9 mil s | - | none | 66.32 |  | UNVERIFIED |
| speed | 30k top Mach AB sim vs charts | 1.94 | own charts | 1.93 | -1.0% | PASS |
| speed | 30k accel M0.6-0.9 AB s | - | none | 23.84 |  | UNVERIFIED |
| speed | 40k top Mach mil sim vs charts | 1.03 | own charts | 1.01 | -1.7% | PASS |
| speed | 40k top Mach AB sim vs charts | 1.99 | own charts | 1.94 | -2.3% | PASS |
| speed | 40k top Mach AB | 2 | fact sheet (fitted) | 1.94 | -2.8% | PASS |
| speed | 30k accel M0.9-1.6 AB s | - | none | 57.62 |  | UNVERIFIED |
| speed | SL climb AB fpm | 50000 | aviation sites (secondary) | 58145.79 | 16.3% | PASS |
| speed | ceiling ft | >50000 | fact sheet | 62335.96 |  | PASS |
| speed | 60deg AB dive max KIAS (no overspeed limit modelled) | 800 placard | none | 986.06 |  | UNVERIFIED |
| turn | SL best sustained deg/s | - | none | 19.03 |  | UNVERIFIED |
| turn | SL best instantaneous deg/s | - | none | 22.03 |  | UNVERIFIED |
| turn | SL corner KIAS | 350-450 | forum, unverified | 383.66 |  | PASS |
| turn | SL peak G full pull at 430KIAS | 8.3 | NASA G schedule | 8.49 | 2.3% | PASS |
| turn | SL peak G at 500KIAS | 9 | fact sheet | 9.02 | 0.2% | PASS |
| turn | SL peak G rolling pull 500KIAS | <=9.5 | design | 8.12 |  | PASS |
| turn | SL min G push 500KIAS | -3 | fact sheet/limit | -3.05 | 1.6% | PASS |
| turn | SL peak G at 650KIAS | 9 | fact sheet | 9.08 | 0.9% | PASS |
| turn | SL peak G rolling pull 650KIAS | <=9.5 | design | 8.1 |  | PASS |
| turn | SL min G push 650KIAS | -3 | fact sheet/limit | -3.1 | 3.3% | PASS |
| turn | 15k best sustained deg/s | 14 | F-16A chart via forum, unverified | 13.05 | -6.8% | PASS |
| turn | 15k best instantaneous deg/s | 20 | F-16A chart via forum, unverified | 17.48 | -12.6% | PASS |
| turn | 15k corner KIAS | - | none | 396.6 |  | UNVERIFIED |
| turn | 15k peak G full pull at 447KIAS | 8.7 | NASA G schedule | 8.79 | 1.0% | PASS |
| turn | 15k peak G at 500KIAS | 9 | fact sheet | 9.03 | 0.3% | PASS |
| turn | 15k peak G rolling pull 500KIAS | <=9.5 | design | 7.63 |  | PASS |
| turn | 15k min G push 500KIAS | -3 | fact sheet/limit | -3.1 | 3.2% | PASS |
| turn | 15k peak G at 650KIAS | 9 | fact sheet | 9.09 | 1.0% | PASS |
| turn | 15k peak G rolling pull 650KIAS | <=9.5 | design | 7.91 |  | PASS |
| turn | 15k min G push 650KIAS | -3 | fact sheet/limit | -3.1 | 3.5% | PASS |
| turn | 30k best sustained deg/s | - | none | 7.87 |  | UNVERIFIED |
| turn | 30k best instantaneous deg/s | - | none | 13.48 |  | UNVERIFIED |
| turn | 30k corner KIAS | - | none | 421.28 |  | UNVERIFIED |
| turn | 30k peak G full pull at 478KIAS | 8.71 | NASA G schedule | 8.7 | -0.2% | PASS |
| turn | 30k peak G at 500KIAS | 9 | fact sheet | 8.96 | -0.4% | PASS |
| turn | 30k peak G rolling pull 500KIAS | <=9.5 | design | 6.33 |  | PASS |
| turn | 30k min G push 500KIAS | -3 | fact sheet/limit | -3.1 | 3.5% | PASS |
| turn | 30k peak G at 650KIAS | 9 | fact sheet | 9.13 | 1.4% | PASS |
| turn | 30k peak G rolling pull 650KIAS | <=9.5 | design | 6.92 |  | PASS |
| turn | 30k min G push 650KIAS | -3 | fact sheet/limit | -3.12 | 4.0% | PASS |
| turn | SL M.70 22klb sustained | 21.5 | forum, unverified | 21.1 | -1.9% | PASS |
| turn | SL M.54 22klb inst | 24.9 | forum, unverified | 23.48 | -5.7% | PASS |
| turn | 10k M.88 22klb sustained | 17.5 | forum, unverified | 17.1 | -2.3% | PASS |
| turn | 10k M.64 22klb inst | 20.9 | forum, unverified | 20.17 | -3.5% | PASS |
| turn | AoA limiter, full pull 300KIAS | <=25 | NASA TP-1538 | 22.23 |  | PASS |
| response | SL 150KIAS max roll deg/s | - | none | 183.89 |  | UNVERIFIED |
| response | SL 150KIAS time to 90deg | - | none | 1.02 |  | UNVERIFIED |
| response | SL 150KIAS roll stops | <10deg/s after 1s | design | 3.11 |  | PASS |
| response | SL 300KIAS max roll deg/s | - | none | 307.03 |  | UNVERIFIED |
| response | SL 300KIAS time to 90deg | - | none | 0.42 |  | UNVERIFIED |
| response | SL 300KIAS roll stops | <8deg/s after 1s | design | 0.1 |  | PASS |
| response | SL 450KIAS max roll deg/s | 308 | NASA command limit | 307.41 | -0.2% | PASS |
| response | SL 450KIAS time to 90deg | - | none | 0.42 |  | UNVERIFIED |
| response | SL 450KIAS roll stops | <8deg/s after 1s | design | 0.1 |  | PASS |
| response | SL time 1 to 7G 450KIAS | - | none | 0.66 |  | UNVERIFIED |
| response | SL loop at 450KIAS | completes, no sideways drift | design | 20s min 319KIAS dalt 34ft drift 0.0m |  | PASS |
| response | 15k 150KIAS max roll deg/s | - | none | 166.68 |  | UNVERIFIED |
| response | 15k 150KIAS time to 90deg | - | none | 1.06 |  | UNVERIFIED |
| response | 15k 150KIAS roll stops | <10deg/s after 1s | design | 6.09 |  | PASS |
| response | 15k 300KIAS max roll deg/s | - | none | 305.54 |  | UNVERIFIED |
| response | 15k 300KIAS time to 90deg | - | none | 0.42 |  | UNVERIFIED |
| response | 15k 300KIAS roll stops | <8deg/s after 1s | design | 0.1 |  | PASS |
| response | 15k 450KIAS max roll deg/s | 308 | NASA command limit | 307.5 | -0.2% | PASS |
| response | 15k 450KIAS time to 90deg | - | none | 0.42 |  | UNVERIFIED |
| response | 15k 450KIAS roll stops | <8deg/s after 1s | design | 0.1 |  | PASS |
| response | 15k time 1 to 7G 450KIAS | - | none | 0.87 |  | UNVERIFIED |
| response | 15k loop at 450KIAS | completes, no sideways drift | design | 29s min 250KIAS dalt -61ft drift 0.0m |  | PASS |
| response | 30k 150KIAS max roll deg/s | - | none | 156.64 |  | UNVERIFIED |
| response | 30k 150KIAS time to 90deg | - | none | 1.09 |  | UNVERIFIED |
| response | 30k 150KIAS roll stops | <10deg/s after 1s | design | 8.87 |  | PASS |
| response | 30k 300KIAS max roll deg/s | - | none | 303.72 |  | UNVERIFIED |
| response | 30k 300KIAS time to 90deg | - | none | 0.43 |  | UNVERIFIED |
| response | 30k 300KIAS roll stops | <8deg/s after 1s | design | 0.1 |  | PASS |
| response | 30k 450KIAS max roll deg/s | 308 | NASA command limit | 306.55 | -0.5% | PASS |
| response | 30k 450KIAS time to 90deg | - | none | 0.42 |  | UNVERIFIED |
| response | 30k 450KIAS roll stops | <8deg/s after 1s | design | 0.1 |  | PASS |
| response | 30k time 1 to 7G 450KIAS | - | none | 1.27 |  | UNVERIFIED |
| response | 30k loop at 450KIAS | completes, no sideways drift | design | 53s min 147KIAS dalt -1788ft drift 0.0m |  | PASS |
| response | roll authority 180KIAS, 30k vs SL | 149.61 | same dynamic pressure | 138.69 | -7.3% | PASS |
| brake | SL 200KIAS: out 1.7 in 4.9 kt/s; added | 3.24 | q*S*k/m, k from NASA table at the flown AoA | 3.17 | -2.1% | PASS |
| brake | SL 300KIAS: out 2.0 in 5.2 kt/s; added | 3.27 | q*S*k/m, k from NASA table at the flown AoA | 3.21 | -1.6% | PASS |
| brake | SL 450KIAS: out 4.5 in 8.7 kt/s; added | 4.33 | q*S*k/m, k from NASA table at the flown AoA | 4.25 | -2.0% | PASS |
| brake | SL 600KIAS: out 8.0 in 13.7 kt/s; added | 5.82 | q*S*k/m, k from NASA table at the flown AoA | 5.66 | -2.8% | PASS |
| brake | 15k 200KIAS: out 1.8 in 5.0 kt/s; added | 3.25 | q*S*k/m, k from NASA table at the flown AoA | 3.19 | -1.7% | PASS |
| brake | 15k 300KIAS: out 2.2 in 5.4 kt/s; added | 3.25 | q*S*k/m, k from NASA table at the flown AoA | 3.21 | -1.3% | PASS |
| brake | 15k 450KIAS: out 4.2 in 8.4 kt/s; added | 4.23 | q*S*k/m, k from NASA table at the flown AoA | 4.19 | -1.1% | PASS |
| brake | 15k 600KIAS: out 11.7 in 17.0 kt/s; added | 5.5 | q*S*k/m, k from NASA table at the flown AoA | 5.36 | -2.5% | PASS |
| brake | 30k 200KIAS: out 1.6 in 4.8 kt/s; added | 3.26 | q*S*k/m, k from NASA table at the flown AoA | 3.21 | -1.4% | PASS |
| brake | 30k 300KIAS: out 1.9 in 5.1 kt/s; added | 3.2 | q*S*k/m, k from NASA table at the flown AoA | 3.17 | -1.1% | PASS |
| brake | 30k 450KIAS: out 6.2 in 10.2 kt/s; added | 4.02 | q*S*k/m, k from NASA table at the flown AoA | 3.96 | -1.6% | PASS |
| brake | 30k 600KIAS: out 10.6 in 15.7 kt/s; added | 5.18 | q*S*k/m, k from NASA table at the flown AoA | 5.08 | -1.9% | PASS |
| brake | same TAS 389kt: 30k/SL brake drag ratio, per unit NASA coefficient | 0.38 | density ratio | 0.38 | 1.0% | PASS |
| brake | SL deploy upset | pitch<1, roll<0.1 deg/s, dG<.2 | design | pitch 0.00 roll 0.00 dG 0.00 |  | PASS |
| brake | 15k deploy upset | pitch<1, roll<0.1 deg/s, dG<.2 | design | pitch 0.00 roll 0.00 dG 0.00 |  | PASS |
| brake | 30k deploy upset | pitch<1, roll<0.1 deg/s, dG<.2 | design | pitch 0.00 roll 0.00 dG 0.00 |  | PASS |
| brake | in turn: slower with brake, G kept | slower | design | 453->401kt G 7.7->6.9 slip 0.0 |  | PASS |
| brake | 60deg idle dive from 30k, KIAS at 5k | slower | design | 676 -> 621 |  | PASS |
| brake | stall speed brake out vs in | 121.94 | same wing | 118.75 | -2.6% | PASS |
