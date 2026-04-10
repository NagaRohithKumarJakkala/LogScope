import socket, time, uuid, subprocess

def blast(num_logs):
    run_id = str(uuid.uuid4())[:8]
    end_marker = f'STRESS-MARKER-{run_id}'
    
    # Listen to vector-agent logs to catch the exact moment the final event emerges
    cmd = ['docker', 'logs', '-f', '--tail', '0', 'vector-agent']
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    time.sleep(0.5) # Wait for log listener to attach

    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.connect(('localhost', 9001))
    
    # Heavy payload: Specifically packed with emails, credit cards, and Indian phone numbers 
    # to push your T2_masking regex gate & modifiers to the absolute limit.
    log_line = b'Stress test checkout user@example.com bought with card 4111222233334444 and phone 9876543210.\n'
    chunk = log_line * num_logs
    
    start = time.time()
    s.sendall(chunk)
    s.sendall(f'{end_marker}\n'.encode())
    
    for line in proc.stdout:
        if end_marker in line:
            end = time.time()
            break
            
        # Hard timeout at 60s
        if time.time() - start > 60:
            print("Tests taking too long! Pipeline choked.")
            end = time.time()
            break
            
    proc.kill()
    s.close()
    
    dur = end - start
    print(f"--> Load: {num_logs} heavy PII logs")
    print(f"    Clear-to-Clear Time: {dur:.3f} seconds")
    print(f"    Throughput: {num_logs/dur:.2f} logs/sec")
    print(f"    Avg Block Latency: {(dur/num_logs)*1000:.3f} ms")
    print("-" * 40)

if __name__ == "__main__":
    print("Starting Stress Test across Vector T0 -> T1 -> T2 (Regex Masking) -> Dummy-LB...")
    blast(500)
    time.sleep(1)
    blast(5000)
    time.sleep(2)
    blast(20000)