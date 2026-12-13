#!/usr/bin/env python3
"""旅行路书 4.0 数值与必填项校验。只读本地文件，纯 Python 3.9+。"""
import json
import re
import sys
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

PREFS = Path(__file__).resolve().parents[1] / "rules" / "01-个人旅行偏好.md"
D = Decimal


def rates():
    rows = {}
    for line in PREFS.read_text(encoding="utf-8").splitlines():
        parts = [p.strip() for p in line.strip("|").split("|")]
        if len(parts) == 3 and parts[0] in ("高速", "市区"):
            low, high = map(D, parts[1:])
            if not (0 < low <= high) or parts[0] in rows:
                raise ValueError("01 油耗表重复或范围不正确")
            rows[parts[0]] = low, high
    return rows["高速"], rows["市区"]


def number(x, integer=False):
    if type(x) not in (int, float, D) or not D(str(x)).is_finite() or x < 0:
        raise ValueError(f"需要非负数字，收到 {x!r}")
    n = D(str(x))
    if integer and n != int(n):
        raise ValueError("分钟数需要整数")
    return n


def clock(s):
    if not isinstance(s, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", s):
        raise ValueError(f"请用 HH:MM 填写时间，收到 {s!r}")
    return int(s[:2]) * 60 + int(s[3:])


def interval(pair):
    a, b = map(number, pair)
    if a > b:
        raise ValueError("区间下限超过上限")
    return a, b


def yuan(n):
    return n.quantize(D(1), rounding=ROUND_HALF_UP)


def filled(value):
    return isinstance(value, str) and bool(value.strip())


def check(plan, routes_only=False):
    errors, details = [], []
    days = plan["days"]
    if not isinstance(days, list) or not days:
        raise ValueError("days 至少要有一天")
    def compare(label, actual, expected):
        if actual != expected:
            errors.append(f"{label} 对比值 {actual}，底稿值 {expected}，请复核来源")

    if not routes_only:
        high, city = rates()
        price = number(plan["price"])
        fuel = [D(0), D(0)]
        incomplete = False
        start = date.fromisoformat(plan["start"]) if plan.get("start") else None
        if not start:
            errors.append("出发日待定，仅可用作规划版")
        if not price or not filled(plan.get("priceNote")):
            errors.append("需提供油价和来源或假设说明")

    km = minutes = D(0)
    for index, day in enumerate(days):
        tag = f"D{index+1}"
        dist = number(day["km"])
        drive = number(day["minutes"], True)
        km += dist
        minutes += drive
        if bool(dist) != bool(drive):
            errors.append(tag + " 驾驶里程和用时不匹配")
        if dist > 900:
            errors.append(tag + " 超过常规 900 公里，需复核或拆程")
        if dist or day.get("map"):
            mp = day.get("map")
            if not mp or not filled(mp.get("source")):
                errors.append(tag + " 缺少地图读数或来源")
            else:
                compare(tag + " 图上公里数与正文", number(mp["km"]), dist)
                compare(tag + " 图上分钟数与正文", number(mp["minutes"], True), drive)
        if routes_only:
            continue
        if start:
            compare(tag + " 日期", day.get("date"), (start + timedelta(days=index)).isoformat())
        if dist:
            departure = clock(day["depart"])
            eta = departure + int(drive + number(day["otherMinutes"], True))
            compare(tag + " 停车时刻", day["park"], f"{eta//60:02d}:{eta%60:02d}")
            if not day.get("sunset"):
                errors.append(tag + " 日落待核，暂不能确认收车余量")
            else:
                margin = clock(day["sunset"]) - eta
                if margin <= 0:
                    errors.append(tag + " 无法在日落前停车")
                elif margin < number(day.get("buffer", 30), True):
                    errors.append(f"{tag} 日落前只余 {margin} 分钟，低于预留")
                details.append(f"{tag} {dist} km，驾驶 {drive} 分，停车后到日落余 {margin} 分")
        else:
            details.append(tag + " 今日不挪车")
        h, c, other = (number(day[key]) for key in ("highway", "city", "other"))
        if h + c + other != dist:
            incomplete = True
            errors.append(tag + " 路况分项与总里程不符")
        extra = (0, 0)
        if other:
            if not day.get("otherRate") or not filled(day.get("otherNote")):
                incomplete = True
                errors.append(tag + " 其他路段缺少油耗区间或依据，油费待核")
            else:
                extra = interval(day["otherRate"])
                if not extra[0]:
                    raise ValueError(tag + " 其他路段油耗不能按零计算")
        for i in (0, 1):
            fuel[i] += (h * high[i] + c * city[i] + other * extra[i]) / 100
        for level in ("30", "60", "120"):
            if not filled(day.get("delays", {}).get(level)):
                errors.append(f"{tag} 缺少晚点 {level} 分钟预案")
        stops = day["stops"]
        ids = set()
        last = -1
        if not stops:
            errors.append(tag + " 无站点")
        for stop in stops:
            if not filled(stop.get("id")) or stop["id"] in ids or not filled(stop.get("name")):
                errors.append(tag + " 站点编号重复或缺少名称、编号")
            ids.add(stop.get("id"))
            when = clock(stop["time"])
            if when < last:
                errors.append(tag + " 站点时间倒序")
            last = when
        if index < len(days)-1:
            hotel = day.get("hotel", {})
            if hotel.get("grade") != "A":
                errors.append(tag + " 当晚住宿未达到 A 级，须披露并核对取舍")
            if not filled(hotel.get("checked")):
                errors.append(tag + " 缺少住宿核验说明")
        if not isinstance(day.get("tickets"), list):
            errors.append(tag + " 缺少预约检查记录")
        else:
            for ticket in day["tickets"]:
                if not all(filled(ticket.get(k)) for k in ("name", "source", "status")):
                    errors.append(tag + " 预约缺名称、渠道或状态")
                if ticket.get("status") not in ("官方已公布", "已预约", "无需预约"):
                    errors.append(tag + " 预约待核或推算：" + str(ticket.get("name")))
                if ticket.get("status") == "官方已公布" and not filled(ticket.get("release")):
                    errors.append(tag + " 缺少首轮放票日期与时刻")

    for key in ("total", "overview"):
        if key == "overview" and plan.get(key) is None:
            continue
        label = "总表" if key == "total" else "全程图"
        compare(label + " 公里数", number(plan[key]["km"]), km)
        compare(label + " 分钟数", number(plan[key]["minutes"], True), minutes)
    details.append(f"逐日合计 {km} km，{int(minutes)//60} 小时 {int(minutes)%60} 分")
    if routes_only:
        return errors, details
    if incomplete:
        details.append("分路况里程或油耗依据不完整，暂不出全程油费与合计。")
    else:
        costs = plan["costs"]
        expected = tuple(yuan(x * price) for x in fuel)
        details.append(f"常规用油 {fuel[0]}–{fuel[1]} L，油费 {expected[0]}–{expected[1]} 元")
        compare("常规油费", interval(costs["油费"]), expected)
        for key in ("高速费", "停车", "住宿", "门票", "餐饮", "接驳"):
            if key not in costs:
                errors.append("缺少预算项：" + key)
        amounts = [interval(pair) for pair in costs.values()]
        compare("预算合计", interval(plan["budget"]), tuple(map(sum, zip(*amounts))))
    return errors, details


def main():
    routes = len(sys.argv) == 3 and sys.argv[1] == "--routes"
    if not routes and len(sys.argv) != 2:
        print("用法：python3 tools/check_roadbook.py [--routes] 行程.json")
        return 2
    try:
        plan = json.loads(Path(sys.argv[-1]).read_text(encoding="utf-8-sig"), parse_float=D)
        errors, details = check(plan, routes)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, ArithmeticError) as exc:
        print(f"无法校验，请检查文件或字段：{exc}")
        return 2
    if routes:
        print("本次只检查图文里程、用时与汇总。")
    if plan.get("demo"):
        print("演示数据，仅用于验证功能。")
    for line in details:
        print(line)
    for line in errors:
        print("需处理：", line)
    print(f"共 {len(errors)} 项需处理。仍须按 07 核对原图、来源、版面和隐私。")
    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main())
