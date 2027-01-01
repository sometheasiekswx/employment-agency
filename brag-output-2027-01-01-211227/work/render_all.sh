# 30fps master as lossless frames, plus 240fps takes of the fast moves that are averaged into real motion blur
H=$1; cd "$(dirname "$0")/../composition"; W=../work; rm -rf $W/f30 $W/f240 $W/done; mkdir -p $W/f240
$H render --fps 30 --format png-sequence --workers 2 --output $W/f30 > $W/r30.log 2>&1 &
( i=0; for s in "63 84" "95 115" "126 147" "153 178" "233 282" "335 363" "373 398"; do set -- $s; $H render --fps 240 --format png-sequence --workers 2 --start $(python3 -c "print($1/30)") --end $(python3 -c "print($2/30)") --output $W/f240/$1 > $W/r$1.log 2>&1; done ) &
wait
for s in "426 462" "560 594"; do set -- $s; $H render --fps 240 --format png-sequence --workers 2 --start $(python3 -c "print($1/30)") --end $(python3 -c "print($2/30)") --output $W/f240/$1 > $W/r$1.log 2>&1 & done; wait; touch $W/done
