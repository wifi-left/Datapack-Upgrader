# sample commands for the 1.20.4 -> 1.21 upgrader
give @s diamond_sword{Enchantments:[{id:"minecraft:sharpness",lvl:3}]}
execute if block 0 0 0 minecraft:stone run say hello
data get entity @s Health
