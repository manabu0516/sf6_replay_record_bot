local IN_PATH = "state_status/sf6_state_status_in.json"
local OUT_PATH = "state_status/sf6_state_status_out.json"

local last_serialized = ""
local last_cmd_id = ""
local frame_count = 0

local function write_status(state_table)
    local serialized = json.dump_string(state_table)
    if not serialized or serialized == last_serialized then
        return
    end
    local f = io.open(OUT_PATH, "w")
    if f then
        f:write(serialized)
        f:close()
        last_serialized = serialized
    end
end

local function get_current_state()
    local state = {
        main_flow = "unknown",
        transition_flow = "none",
        active_flows = {},
        is_battle = false,
        round = -1,
        winner = -1,
        match_is_finished = false,
        is_pause = false,
        is_replay_finished = false,
        last_cmd_id = last_cmd_id
    }

    local b_flow_mgr = sdk.get_managed_singleton("app.bFlowManager")
    if b_flow_mgr then
        -- 1. メインフロー取得
        local ok_main, main_flow = pcall(function() return b_flow_mgr:call("get_MainFlow") end)
        if ok_main and main_flow and main_flow:get_type_definition() then
            state.main_flow = main_flow:get_type_definition():get_full_name()
            state.is_battle = (state.main_flow == "app.battle.bBattleFlow")

            -- 2. bBattleFlow の試合進行・終了フラグを取得
            if state.is_battle then
                local ok_r, round = pcall(function() return main_flow:get_field("m_round") end)
                if ok_r and round ~= nil then state.round = round end

                local ok_w, winner = pcall(function() return main_flow:get_field("m_winner") end)
                if ok_w and winner ~= nil then state.winner = winner end

                -- MatchLog.is_finished 取得
                local ok_ml, match_log = pcall(function() return main_flow:get_field("m_match_log") end)
                if ok_ml and match_log then
                    local ok_fin, is_fin = pcall(function() return match_log:get_field("is_finished") end)
                    if ok_fin and is_fin ~= nil then
                        state.match_is_finished = (is_fin == true)
                    end
                end

                -- uBattleCore.m_is_pause 取得（リプレイ終了後のメニュー表示検知用）
                local ok_bc, battle_core = pcall(function() return main_flow:get_field("m_battle_core") end)
                if ok_bc and battle_core then
                    local ok_p, is_p = pcall(function() return battle_core:get_field("m_is_pause") end)
                    if ok_p and is_p ~= nil then
                        state.is_pause = (is_p == true)
                    end
                end

                -- 総合終了判定
                if state.match_is_finished then
                    state.is_replay_finished = true
                end
            end
        end

        -- 3. 遷移中フロー取得
        local ok_trans, trans_flow = pcall(function() return b_flow_mgr:get_field("m_transition_flow") end)
        if ok_trans and trans_flow and trans_flow:get_type_definition() then
            state.transition_flow = trans_flow:get_type_definition():get_full_name()
        end

        -- 4. アクティブフロー一覧取得
        local ok_list, flows_list = pcall(function() return b_flow_mgr:get_field("m_flows") end)
        if ok_list and flows_list then
            local ok_cnt, count = pcall(function() return flows_list:call("get_Count") end)
            if ok_cnt and count then
                for i = 0, count - 1 do
                    local ok_item, item = pcall(function() return flows_list:call("get_Item", i) end)
                    if ok_item and item and item:get_type_definition() then
                        table.insert(state.active_flows, item:get_type_definition():get_full_name())
                    end
                end
            end
        end
    end

    return state
end


re.on_frame(function()
    frame_count = frame_count + 1

    local current_state = get_current_state()
    write_status(current_state)
end)
