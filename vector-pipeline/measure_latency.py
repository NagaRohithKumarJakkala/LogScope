import socket, time, os

def test_throughput_latency():
    print("Starting Pipeline Latency Benchmark (via Raw TCP)...")
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.connect(('localhost', 9001))
    
    latencies = []
    
    for i in range(10):
        start = time.time()
        payload = f'UPDATED-LATENCY-BENCH-{i}\n'.encode()
        s.sendall(payload)
        
        while True:
            # Check vector-agent logs
            logs = os.popen('docker logs --tail 20 vector-agent 2>&1').read()
            if f'UPDATED-LATENCY-BENCH-{i}' in logs:
                end = time.time()
                latencies.append((end - start) * 1000)
                break
            time.sleep(0.01)
            if time.time() - start > 2.0:
                print(f'Timeout on sequence {i}')
                break
    s.close()
    
    if latencies:
        print(f"\nResults:")
        print(f"Average Pipeline Latency: {sum(latencies)/len(latencies):.2f} ms")
        print(f"Min Latency: {min(latencies):.2f} ms")
        print(f"Max Latency: {max(latencies):.2f} ms")

if __name__ == "__main__":
    test_throughput_latency()